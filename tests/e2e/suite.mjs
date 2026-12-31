// Browser-Tests (Playwright + Chromium) gegen die echte App. Ausführen: npm run test:e2e (4 Teile parallel)
// Voraussetzung: `npm install` (playwright-core) und ein Chromium (CHROME_PATH oder /opt/pw-browsers).
// Netzwerk wird gestubbt, die App läuft über einen lokalen Static-Server; ohne Browser werden die Tests übersprungen.
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mvt, pmtiles, place } from '../helpers-pmtiles.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// E2E_ROOT=dist prüft den verkleinerten Build (so, wie er veröffentlicht wird); sonst die Quellen
const ROOT = fileURLToPath(
  new URL(`../../${process.env.E2E_ROOT || 'Trip-Planer'}/`, import.meta.url),
);
const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH))
    return process.env.CHROME_PATH;
  for (const base of [process.env.PLAYWRIGHT_BROWSERS_PATH, '/opt/pw-browsers'].filter(Boolean)) {
    if (!fs.existsSync(base)) continue;
    for (const d of fs
      .readdirSync(base)
      .filter((x) => /^chromium-\d+$/.test(x))
      .sort()
      .reverse()) {
      for (const sub of ['chrome-linux64', 'chrome-linux']) {
        const p = path.join(base, d, sub, 'chrome');
        if (fs.existsSync(p)) return p;
      }
    }
  }
  return null;
}
let chromium = null,
  importErr = '';
try {
  ({ chromium } = await import('playwright-core'));
} catch (e) {
  importErr = e.message; /* nicht installiert */
}
// Sonst der Browser, den playwright-core selbst installiert hat (CI: npx playwright-core install chromium)
const own = (() => {
  try {
    const p = chromium?.executablePath();
    return p && fs.existsSync(p) ? p : null;
  } catch (e) {
    return null;
  }
})();
const chrome = findChrome() || own;
const SKIP = !chromium || !chrome ? 'playwright-core oder Chromium fehlt' : false;
// In CI nie still überspringen – sonst ist die Prüfung grün, obwohl kein Test lief
if (SKIP && process.env.CI)
  throw new Error(
    `Browser-Tests: ${SKIP} – playwright-core: ${chromium ? 'ok' : importErr}, Browser: ${chrome || '–'}, PLAYWRIGHT_BROWSERS_PATH=${process.env.PLAYWRIGHT_BROWSERS_PATH || '–'}`,
  );

let server, base, browser;
const day = (n) => {
  const x = new Date();
  x.setDate(x.getDate() + n);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

const FIXTURE = () => ({
  tp_onboarded: '1',
  tp_start: day(2),
  tp_tripname: 'Japan im Herbst',
  tp_tripcountry: 'Japan',
  tp_tripcountry_manual: '1',
  tp_crawled: '1',
  tp_places: JSON.stringify([
    {
      id: 1,
      name: 'Tokio',
      nights: 4,
      lat: 35.6762,
      lng: 139.6503,
      hotel: 'Hotel Gracery',
      hotelLat: 35.6955,
      hotelLng: 139.7006,
      transport: 'Flug · LH 716',
    },
    {
      id: 2,
      name: 'Kyoto',
      nights: 3,
      lat: 35.0116,
      lng: 135.7681,
      hotel: 'Royal Park',
      hotelLat: 35.0094,
      hotelLng: 135.76,
      transport: 'Zug',
      transit: { train: 'Nozomi 215', dep: '09:33', seat: '12A', note: 'JR Pass' },
    },
    {
      id: 3,
      name: 'Osaka',
      nights: 2,
      lat: 34.6937,
      lng: 135.5023,
      hotel: 'Cross Hotel',
      hotelLat: 34.6702,
      hotelLng: 135.5017,
      transport: 'Mietwagen',
    },
  ]),
  tp_acts: JSON.stringify([
    {
      id: 11,
      topPlace: 'Tokio',
      type: '🏯 Sehenswürdigkeit',
      title: 'Senso-ji Tempel',
      desc: 'Tempel',
      lat: 35.7148,
      lng: 139.7967,
      favorite: true,
      day: day(3),
      dayOrder: 0,
      time: '09:00',
    },
    {
      id: 12,
      topPlace: 'Tokio',
      type: '🍣 Restaurant',
      title: 'Ichiran Ramen',
      desc: 'Ramen',
      lat: 35.6595,
      lng: 139.7005,
      favorite: false,
      day: day(3),
      dayOrder: 1,
      time: '19:00',
    },
    {
      id: 13,
      topPlace: 'Kyoto',
      type: '🏯 Sehenswürdigkeit',
      title: 'Fushimi Inari',
      desc: 'Schrein',
      lat: 34.9671,
      lng: 135.7727,
      favorite: true,
      day: '',
      dayOrder: 0,
      time: '',
    },
  ]),
  tp_budget: JSON.stringify({
    travelers: [
      { id: 't1', name: 'Anna' },
      { id: 't2', name: 'Ben' },
    ],
    budget: { Hotel: 1000, Essen: 500 },
    entries: [
      {
        id: 'b1',
        cat: 'Hotel',
        desc: 'Hotel',
        place: 'Tokio',
        date: day(2),
        amount: 520,
        cur: 'EUR',
        origAmount: 520,
        paidBy: 't1',
        splitAmong: ['t1', 't2'],
      },
      {
        id: 'b2',
        cat: 'Essen',
        desc: 'Sushi',
        place: 'Tokio',
        date: day(3),
        amount: 80,
        cur: 'EUR',
        origAmount: 80,
        paidBy: 't2',
        splitAmong: ['t1', 't2'],
      },
    ],
  }),
  tp_pack: JSON.stringify({
    v: 3,
    active: 'l0',
    lists: [{ id: 'l0', name: 'Gemeinsam', items: [] }],
  }),
});

before(async () => {
  if (SKIP) return;
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/') p = '/index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
      res.writeHead(404);
      return res.end('nicht gefunden');
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({
    executablePath: chrome,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
  }); // Software-WebGL für die Vektorkarte
});
after(async () => {
  await browser?.close();
  await new Promise((r) => server?.close(r));
});

let ctx, page, errors;
async function open(seed = FIXTURE(), { dark = false, beforeGoto = null, waitLazy = true } = {}) {
  ctx = await browser.newContext({
    serviceWorkers: 'block',
    viewport: { width: 390, height: 844 },
    locale: 'de-DE',
    colorScheme: dark ? 'dark' : 'light',
  });
  page = await ctx.newPage();
  errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const u = r.request().url();
    const json = (body) =>
      r.fulfill({
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(body),
      });
    if (/api\.frankfurter/.test(u)) {
      const row = (date, quote, rate) => ({ date, base: 'EUR', quote, rate });
      if (/from=/.test(u))
        return json(
          Array.from({ length: 31 }, (_, i) => [
            row(day(i - 30), 'JPY', 158 + i * 0.1),
            row(day(i - 30), 'USD', 1.1),
          ]).flat(),
        );
      const rates = { JPY: 160, USD: 1.1, GBP: 0.85, CHF: 0.95, KES: 150, BTC: 0.00001 };
      return json(Object.entries(rates).map(([q, r]) => row(day(0), q, r)));
    }
    if (/api\.open-meteo/.test(u))
      return json({
        daily: {
          time: [],
          weather_code: [],
          temperature_2m_max: [],
          temperature_2m_min: [],
          precipitation_probability_max: [],
        },
      });
    return r.abort();
  });
  await page.addInitScript((s) => {
    // Läuft auch in eingebetteten Fenstern (z. B. Puter-iframe ohne Speicherzugriff) → dort nichts tun.
    try {
      if (window.top !== window) return;
      localStorage.getItem('__seeded');
    } catch (e) {
      return;
    }
    if (localStorage.getItem('__seeded')) return;
    localStorage.setItem('__seeded', '1');
    Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, v));
    sessionStorage.setItem('tp_crawled_session', '1');
  }, seed);
  if (beforeGoto) await beforeGoto(page);
  await page.goto(base + 'index.html');
  await page.waitForFunction(
    () =>
      typeof switchView === 'function' && document.getElementById('hero-num')?.innerText !== '–',
  );
  if (waitLazy) {
    await page.waitForFunction(() => window.lazyLoaded === true, null, { timeout: 15000 }); // Karte und Module nachgeladen
    // Das erste Laden der Aktivitäten beginnt danach: abwarten, damit es nicht in die Stubs des Tests läuft
    await page.waitForFunction(() => !Object.keys(actsFill).length, null, { timeout: 15000 });
  }
}
afterEach(async () => {
  await ctx?.close();
  ctx = null;
});
const go = (view, title) => page.evaluate(([v, t]) => switchView(v, t), [view, title]);
// Parallel: tests/e2e/app-N.e2e.mjs laden diese Datei mit E2E_SHARD=„i/n“ – jeder Teil nimmt jeden n-ten Test
// in eigenem Prozess mit eigenem Browser. Ohne Angabe laufen alle Tests (node --test tests/e2e/suite.mjs).
const [SHARD_I, SHARD_N] = (process.env.E2E_SHARD || '0/1').split('/').map(Number);
let testNo = 0;
const t = (name, fn) => {
  if (testNo++ % SHARD_N === SHARD_I) test(name, { skip: SKIP }, fn);
};
// Der Tagesplan zeigt einen Tag: wie ein Nutzer in der Tagesleiste antippen und den Wechsel abwarten
async function pickDay(d) {
  const b = page.locator(`#dayPlanList .dp-d[data-day="${d}"]`);
  if ((await b.getAttribute('aria-selected')) !== 'true') await b.click();
  await page.waitForFunction(
    (x) =>
      !document.querySelector('#dayPlanList .dp-ghost') &&
      document.querySelector('#dayPlanList .dayplan-card.dp-day')?.dataset.day === x,
    d,
  );
}
// Die App fragt schon beim Start die KI – im Test ohne Worker (404) pausiert sie die Worker-KI dann.
// Für Tests, die die KI selbst stubben: laufenden Auftrag abwarten und den Zustand zurücksetzen.
const resetAi = () =>
  page.evaluate(async () => {
    try {
      await descJob;
    } catch (e) {}
    workerAiDownUntil = 0;
    descTried.clear();
  });
// Laufende Aktivitäten-Suche (z. B. beim Start) abwarten, damit ein eigener loadCategory-Aufruf neu sucht
const crawlIdle = () =>
  page.waitForFunction(() => !Object.keys(actsFill).length && !catsLoading.size, null, {
    timeout: 15000,
  });
const dayCard = (d) => page.locator(`#dayPlanList .dayplan-card.dp-day[data-day="${d}"]`);

t('Start: lädt ohne JavaScript-Fehler, Countdown und Reisetage-Leiste', async () => {
  await open();
  assert.equal(await page.locator('#homeHeadline').innerText(), 'Noch 2 Tage');
  assert.match(
    await page.locator('#homeEyebrow').innerText(),
    /^\d\d\.\d\d\. – \d\d\.\d\d\.\d{4}$/,
  );
  // 9 Nächte = 10 Reisetage, noch keiner vorbei
  assert.equal(await page.locator('#homeDaysBar span').count(), 10);
  assert.equal(await page.locator('#homeDaysBar span.past, #homeDaysBar span.now').count(), 0);
  assert.match(await page.locator('#homeNext').innerText(), /Tokio/);
  assert.deepEqual(errors, []);
});

t('Start: Statistik zählt Orte und Nächte', async () => {
  await open();
  const nums = await page.locator('#homeStats .stat-num').allInnerTexts();
  assert.deepEqual(nums, ['3', '9']);
  assert.match(await page.locator('#homeStats').innerText(), /Orte[\s\S]*Nächte/);
});

t('Menü: jeder Menüpunkt zeigt seine Ansicht', async () => {
  await open();
  const items = [
    ['places', 'view-places'],
    ['map', 'view-map'],
    ['activities', 'view-activities'],
    ['dayplan', 'view-dayplan'],
    ['currency', 'view-currency'],
    ['budget', 'view-budget'],
    ['phrases', 'view-phrases'],
    ['documents', 'view-documents'],
    ['journal', 'view-journal'],
    ['emergency', 'view-emergency'],
    ['home', 'view-home'],
  ];
  for (const [id, view] of items) {
    await page.click('#menuBtn');
    await page.click(`#menu-${id}`);
    await page.waitForFunction(
      (v) => document.getElementById(v)?.classList.contains('active'),
      view,
    );
    assert.equal(
      await page.locator('.view.active').count(),
      1,
      `${view}: genau eine aktive Ansicht`,
    );
  }
  assert.deepEqual(errors, []);
});

t('Stationen: drei Karten, gerade (nicht gedreht), gleiche Breite', async () => {
  await open();
  await go('view-places', 'Stationen');
  const cards = page.locator('#placesList .place-card.station');
  assert.equal(await cards.count(), 3);
  const info = await cards.evaluateAll((els) =>
    els.map((e) => ({
      tf: getComputedStyle(e).transform,
      w: Math.round(e.getBoundingClientRect().width),
    })),
  );
  assert.ok(
    info.every((i) => i.tf === 'none' || i.tf === 'matrix(1, 0, 0, 1, 0, 0)'),
    JSON.stringify(info),
  );
  assert.equal(new Set(info.map((i) => i.w)).size, 1);
});

t('Stationen: Verbindung zeigt Zug ohne Shinkansen-Option', async () => {
  await open();
  await go('view-places', 'Stationen');
  const text = await page.locator('#placesList').evaluate((el) => el.textContent);
  assert.match(text, /geschätzt per Zug/);
  assert.doesNotMatch(text, /Shinkansen/);
});

t('Aktivitäten: Liste, kein Favoriten-Filter mehr (dafür ist der Tagesplan da)', async () => {
  await open();
  await go('view-activities', 'Aktivitäten');
  assert.match(await page.locator('#view-activities').innerText(), /Senso-ji/);
  assert.equal(await page.locator('#activityFilters .chip', { hasText: 'Favoriten' }).count(), 0);
});

t('Tagesplan: nur Favoriten – geplante unter ihrem Tag, ungeplante getrennt', async () => {
  await open();
  await go('view-dayplan', 'Tagesplan');
  await pickDay(day(3));
  const txt = await page.locator('#dayPlanList').innerText();
  assert.match(await dayCard(day(3)).innerText(), /Senso-ji/);
  assert.match(txt, /Gemerkt, noch ohne Tag[\s\S]*Fushimi/);
  // Nicht gemerkt: steht nicht im Plan, darf aber als „Vorschlag in der Nähe“ auftauchen
  assert.doesNotMatch(await dayCard(day(3)).innerText(), /Ichiran/);
  assert.doesNotMatch(txt.split('Vorschlag in der Nähe')[0], /Ichiran/);
  assert.ok((await page.locator('#dayPlanList .dayplan-card[data-day]').count()) >= 1);
});

t('Tagesplan: eigene Punkte anlegen, abhaken – erledigte rutschen nach unten', async () => {
  await open();
  await go('view-dayplan', 'Tagesplan');
  await page.click('#view-dayplan .fab-add-act');
  await page.waitForFunction(() => document.getElementById('modal-plan').open);
  await page.fill('#pl-text', 'Frühstück am Bahnhof');
  await page.click('#modal-plan .btn:not(.btn-secondary)');
  await page.click('#view-dayplan .fab-add-act');
  await page.fill('#pl-text', 'Tempelbesuch');
  await page.click('#modal-plan .btn:not(.btn-secondary)');
  const order = async () => await page.locator('#dayPlanList .dayplan-item-title').allInnerTexts();
  let titles = await order();
  assert.ok(titles.indexOf('Frühstück am Bahnhof') < titles.indexOf('Tempelbesuch'));
  await page
    .locator('#dayPlanList .plan-check[data-kind="pt"]:not(:checked)')
    .first()
    .click({ force: true });
  await page.waitForFunction(
    () => document.querySelector('#dayPlanList .dayplan-item.is-done') !== null,
  );
  titles = await order();
  assert.ok(
    titles.indexOf('Tempelbesuch') < titles.indexOf('Frühstück am Bahnhof'),
    'erledigter Punkt rutscht nach unten',
  );
  await page.reload();
  await go('view-dayplan', 'Tagesplan');
  assert.match(await page.locator('#dayPlanList').innerText(), /Frühstück am Bahnhof/);
});

t('Tagesplan: Neuzeichnen im Hintergrund springt nicht nach oben', async () => {
  await open();
  await page.setViewportSize({ width: 390, height: 500 });
  await go('view-dayplan', 'Tagesplan');
  await page.evaluate(() => {
    const d = dayPlanSel;
    for (let i = 0; i < 12; i++)
      planPoints.push({ id: 9000 + i, text: `Punkt ${i}`, day: d, city: cityOfDay(d), order: i });
    renderDayPlan();
  });
  const top = await page.evaluate(() => {
    const l = document.getElementById('dayPlanList');
    l.scrollTop = 300;
    return l.scrollTop;
  });
  assert.ok(top > 100, 'Liste lässt sich scrollen');
  // z. B. Bild, Route oder Standort kommt an und zeichnet den Plan neu
  const after = await page.evaluate(() => {
    renderDayPlan();
    return document.getElementById('dayPlanList').scrollTop;
  });
  assert.equal(after, top);
  await page.setViewportSize({ width: 390, height: 844 });
});

t('Tagesplan: eigener Punkt umbenennen', async () => {
  await open();
  await go('view-dayplan', 'Tagesplan');
  await page.click('#view-dayplan .fab-add-act');
  await page.fill('#pl-text', 'Alt');
  await page.click('#modal-plan .btn:not(.btn-secondary)');
  await page.click('#dayPlanList .dayplan-more > summary >> nth=0');
  await page.click('#dayPlanList .dp-edit >> nth=0');
  await page.waitForFunction(() => document.getElementById('modal-plan').open);
  await page.fill('#pl-text', 'Neu');
  await page.click('#modal-plan .btn:not(.btn-secondary)');
  const txt = await page.locator('#dayPlanList').innerText();
  assert.match(txt, /Neu/);
  assert.doesNotMatch(txt, /\bAlt\b/);
});

t('Stationen: umbenennen behält die Station und ihre Aktivitäten', async () => {
  await open();
  await go('view-places', 'Stationen');
  await page.click('.place-more summary >> nth=0');
  await page.click('text=Umbenennen >> nth=0');
  await page.waitForFunction(() => document.getElementById('modal-rename').open);
  await page.fill('#rn-name', 'Neu Tokio');
  await page.click('#modal-rename .btn:not(.btn-secondary)');
  const txt = await page.locator('#view-places').innerText();
  assert.match(txt, /Neu Tokio/);
});

t('Stationen: Notiz hinzufügen und auf der Karte anzeigen', async () => {
  await open();
  await go('view-places', 'Stationen');
  await page.locator('#placesList .station-head >> nth=0').click();
  await page.click('#placesList .st-link:has-text("Notiz hinzufügen") >> nth=0');
  await page.waitForFunction(() => document.getElementById('modal-place-notes').open);
  await page.fill('#pn-text', 'Check-in ab 15 Uhr, siehe https://example.com/buchung.');
  await page.click('#modal-place-notes .btn:not(.btn-secondary)');
  await page.locator('#placesList .place-notes >> nth=0').waitFor();
  assert.match(
    await page.locator('#placesList .place-notes >> nth=0').innerText(),
    /Check-in ab 15 Uhr/,
  );
  const link = page.locator('#placesList .place-notes a >> nth=0');
  assert.equal(await link.getAttribute('href'), 'https://example.com/buchung');
  assert.equal(await link.getAttribute('target'), '_blank');
  const saved = await page.evaluate(() => JSON.stringify(localStorage));
  assert.match(saved, /Check-in ab 15 Uhr/);
  assert.deepEqual(errors, []);
});

t('Stationen: eingeklappt kompakt, Tipp klappt Details auf', async () => {
  await open();
  await go('view-places', 'Stationen');
  const card = page.locator('#placesList .place-card.station >> nth=0');
  assert.equal(await card.locator('.station-details').isVisible(), false);
  assert.match(
    await card.locator('.station-head').innerText(),
    /\d{2}\.\d{2}\.[\s\S]*N(acht|ächte)/,
  );
  await card.locator('.station-head').click();
  assert.equal(await card.locator('.nights-row').isVisible(), true);
  assert.equal(await card.locator('.station-head').getAttribute('aria-expanded'), 'true');
  // Anreise: eine Zeile, aufgeklappt mit Transportmittel und gebuchter Verbindung
  const arrival = page.locator('#placesList .transit-leg--end >> nth=0');
  assert.match(await arrival.locator('summary').innerText(), /Anreise nach/);
  await arrival.locator('summary').click();
  assert.match(await arrival.innerText(), /Transport und Buchung/);
  assert.deepEqual(errors, []);
});

t('Stationen: Buchungsbestätigung an die Unterkunft anhängen und öffnen', async () => {
  await open();
  await go('view-places', 'Stationen');
  const card = page.locator('#placesList .place-card.station >> nth=0');
  await card.locator('.station-head').click();
  await card.locator('.att-add').click();
  await page.waitForFunction(() => document.getElementById('modal-doc').open);
  assert.equal(await page.inputValue('#doc-cat'), 'hotel');
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  await page.setInputFiles('#docFileInput', {
    name: 'buchung.png',
    mimeType: 'image/png',
    buffer: png,
  });
  await page.fill('#doc-title', 'Hotel Bestätigung');
  await page.click('#docSaveBtn');
  const chip = page
    .locator('#placesList .place-card.station >> nth=0')
    .locator('.att-open[data-att-open]');
  await chip.waitFor();
  assert.match(await chip.innerText(), /Hotel Bestätigung/);
  await chip.click();
  await page.waitForFunction(() => document.getElementById('modal-doc-viewer').open);
  assert.deepEqual(errors, []);
});

t('Währungsrechner: 250 EUR → 40.000 JPY mit gestubbtem Kurs, Rückrichtung', async () => {
  await open();
  await go('view-currency', 'Währungsrechner');
  await page.waitForFunction(() => !/lädt/i.test(document.getElementById('fxMeta').textContent));
  // Standard bei einer Japan-Reise: Yen oben, Euro unten
  assert.equal(await page.locator('#fxFromCcy').inputValue(), 'JPY');
  assert.equal(await page.locator('#fxToCcy').inputValue(), 'EUR');
  assert.equal((await page.locator('#fxChips .chip-sm').allInnerTexts())[0], '1.000 JPY');
  await page.selectOption('#fxFromCcy', 'EUR');
  await page.selectOption('#fxToCcy', 'JPY');
  await page.fill('#fxFromAmt', '250');
  await page.waitForFunction(() => /40[.,]?000/.test(document.getElementById('fxToAmt').value));
  await page.fill('#fxToAmt', '16000');
  await page.waitForFunction(() =>
    /^100([.,]0+)?$/.test(document.getElementById('fxFromAmt').value),
  );
});

t(
  'Große Beträge: Rechner zeigt auch 798 Millionen Yen, Ausgabe über 10 Millionen Dong geht',
  async () => {
    await open();
    await go('view-currency', 'Währungsrechner');
    await page.waitForFunction(() => !/lädt/i.test(document.getElementById('fxMeta').textContent));
    await page.fill('#fxFromAmt', '798000000'); // 160 Yen je Euro
    assert.equal(await page.inputValue('#fxToAmt'), '4.987.500');
    await page.fill('#fxToAmt', '20000000');
    assert.equal(await page.inputValue('#fxFromAmt'), '3.200.000.000');
    await go('view-budget', 'Reisekosten');
    const add = (amount, cur) =>
      page.evaluate(
        ([a, c]) => {
          fxRates.VND = 25000;
          openBudgetModal();
          const sel = document.getElementById('b-cur');
          if (![...sel.options].some((o) => o.value === c)) sel.add(new Option(c, c));
          sel.value = c;
          document.getElementById('b-amount').value = a;
          const n = budget.entries.length;
          addBudgetEntry();
          document.getElementById('modal-budget').close();
          return budget.entries.length > n ? budget.entries.at(-1).amount : null;
        },
        [amount, cur],
      );
    assert.equal(await add('12500000', 'VND'), 500);
    assert.equal(await add('999000000000', 'JPY'), null); // mehr als 10 Millionen Euro bleibt ungültig
    assert.equal(await add('12500000', 'EUR'), null);
    assert.deepEqual(errors, []);
  },
);

t('Reisekosten: Summe aus den Ausgaben, Kostenaufteilung nennt Ausgleich', async () => {
  await open();
  await go('view-budget', 'Reisekosten');
  assert.match(await page.locator('#budgetTop').innerText(), /600[,.]00|600\s?€/);
  assert.match(await page.locator('#budgetEntries').innerText(), /Hotel/);
  // Kategorien als Legende unter dem Balken; ohne Ausgaben/Budget erst auf Wunsch
  assert.equal(await page.locator('#budgetTop .budget-cats .budget-cat').count(), 2);
  assert.match(await page.locator('#budgetTop .budget-cats-more').innerText(), /3 weitere/);
  await page.click('#budgetTop .budget-cats-more');
  assert.equal(await page.locator('#budgetTop .budget-cats .budget-cat').count(), 5);
  assert.deepEqual(errors, []);
});

t('Notfall (Japan): 110 und 119, Nummern als tel:-Links', async () => {
  await open();
  await go('view-emergency', 'Notfall');
  const hrefs = await page
    .locator('#emergencyContent a.em-call.urgent')
    .evaluateAll((a) => a.map((x) => x.getAttribute('href')));
  assert.deepEqual(hrefs, ['tel:110', 'tel:119']);
});

t(
  'Länderwechsel auf Italien: Rückfrage, Reise gelöscht, SOS zeigt 112/113/118/115, Sicherung vorhanden',
  async () => {
    await open();
    page.on('dialog', (d) => d.accept());
    await page.evaluate(() => openSettings());
    await page.fill('#s-tripcountry', 'Italien');
    await page.evaluate(() => saveSettings());
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem('tp_places') || '[]').length === 0,
    );
    assert.equal(await page.evaluate(() => localStorage.getItem('tp_tripcountry')), 'Italien');
    await go('view-emergency', 'Notfall');
    const nums = await page
      .locator('#emergencyContent a.em-call.urgent .em-call-num')
      .allInnerTexts();
    assert.deepEqual(nums, ['112', '113', '118', '115']);
    assert.ok(
      await page.evaluate(() => Object.keys(localStorage).some((k) => /backup|preimport/i.test(k))),
      'Sicherung fehlt',
    );
  },
);

t('Länderwechsel: „Abbrechen“ in der Rückfrage ändert nichts', async () => {
  await open();
  page.on('dialog', (d) => d.dismiss());
  await page.evaluate(() => openSettings());
  await page.fill('#s-tripcountry', 'Italien');
  await page.evaluate(() => saveSettings());
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('tp_places')).length), 3);
  assert.equal(await page.evaluate(() => localStorage.getItem('tp_tripcountry')), 'Japan');
});

t('Packliste: Eintrag hinzufügen, abhaken, bleibt nach Neuladen erhalten', async () => {
  await open();
  await page.click('#packHandle');
  await page.fill('#packAddInput', 'Reiseadapter');
  await page.press('#packAddInput', 'Enter');
  await page.waitForSelector('#packItems >> text=Reiseadapter');
  await page.reload();
  await page.waitForFunction(() => typeof switchView === 'function');
  assert.ok(await page.evaluate(() => /Reiseadapter/.test(localStorage.getItem('tp_pack'))));
});

t('Einstellungen: Reiseland und Datum werden gespeichert und überstehen ein Neuladen', async () => {
  await open();
  await page.evaluate(() => openSettings());
  await page.fill('#s-tripname', 'Testreise');
  await page.fill('#s-startdate', day(10));
  await page.evaluate(() => saveSettings());
  await page.reload();
  await page.waitForFunction(
    () => document.getElementById('homeHeadline')?.innerText === 'Noch 10 Tage',
  );
  assert.equal(await page.evaluate(() => localStorage.getItem('tp_tripname')), 'Testreise');
});

t('Design: Dunkelmodus per Systemeinstellung und Umschalten', async () => {
  await open(FIXTURE(), { dark: true });
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.notEqual(bg, 'rgb(255, 255, 255)');
  await page.evaluate(() => setTheme('light'));
  assert.equal(
    await page.evaluate(() => document.documentElement.getAttribute('data-theme')),
    'light',
  );
});

t(
  'Sprache: Umschalten auf Englisch ohne Neuladen, bleibt gespeichert, zurück auf Deutsch',
  async () => {
    await open();
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'de');
    const menuSettings = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('#sideMenu *, nav *')]
          .map((e) => e.childNodes)
          .flatMap((c) => [...c])
          .filter((n) => n.nodeType === 3)
          .map((n) => n.nodeValue.trim())
          .filter(Boolean),
      );
    const legal = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('#set-p-legal a')].map((a) => a.getAttribute('href')),
      );
    await page.evaluate(() => setLanguage('en'));
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
    assert.ok((await menuSettings()).includes('Settings'));
    // Rechtstexte: auf Englisch die übersetzten Seiten
    assert.deepEqual(await legal(), ['privacy.html', 'terms.html', 'legal-notice.html']);
    assert.equal(
      await page.getAttribute('#modal-budget #b-desc', 'placeholder'),
      'e.g. train ticket, museum',
    );
    assert.equal(await page.getAttribute('[data-lang="en"]', 'aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => t('app.language.label')), 'Language');
    await go('view-todos', 'ToDos');
    await page.waitForFunction(
      () => document.getElementById('todoNewBtn')?.getAttribute('aria-label') === 'New task',
    );
    assert.equal(await page.locator('#modal-todo-title').innerText(), 'Edit task');
    // Texte aus app.js: Seitentitel, Stationsliste
    assert.equal(await page.locator('#pageTitle').innerText(), 'To-dos');
    await go('view-places', '');
    assert.match(await page.locator('#pageTitle').innerText(), /^Stops \(\d+\)$/);
    assert.match(await page.locator('#view-places').innerText(), /\bnights?\b/);
    assert.doesNotMatch(await page.locator('#view-places').innerText(), /Nächte|Unterkunft/);
    await page.reload();
    await page.waitForFunction(() => document.documentElement.lang === 'en');
    await page.waitForFunction(
      () => document.getElementById('set-lang')?.textContent === 'Language',
    );
    await page.evaluate(() => setLanguage('de'));
    // tp:langchange zeichnet die App-Texte sofort neu
    await page.waitForFunction(() =>
      /^Stationen \(\d+\)$/.test(document.getElementById('pageTitle').innerText),
    );
    assert.match(await page.locator('#view-places').innerText(), /Nächte?/);
    assert.ok((await menuSettings()).includes('Einstellungen'));
    assert.equal(
      await page.getAttribute('#modal-budget #b-desc', 'placeholder'),
      'z. B. Zugticket, Museum',
    );
    assert.equal(await page.evaluate(() => localStorage.getItem('tp_lang')), 'de');
    assert.deepEqual(await legal(), [
      'datenschutz.html',
      'nutzungsbedingungen.html',
      'impressum.html',
    ]);
    assert.deepEqual(errors, []);
  },
);

t(
  'Tastatur: Fokus bleibt im offenen Menü und im Dialog und kehrt nach dem Schließen zurück',
  async () => {
    await open();
    const where = () =>
      page.evaluate(() => {
        const a = document.activeElement;
        return {
          id: a?.id || '',
          inDrawer: !!a?.closest('#drawer'),
          inDialog: !!a?.closest('dialog[open]'),
        };
      });
    await page.focus('#menuBtn');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement?.closest('#drawer'));
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press(i % 7 === 6 ? 'Shift+Tab' : 'Tab');
      const w = await where();
      assert.ok(w.inDrawer || w.id === 'menuBtn', `Fokus außerhalb des Menüs: ${w.id}`);
    }
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.activeElement?.id === 'menuBtn');
    // Dialog (showModal): Tab bleibt im Dialog, Escape gibt den Fokus an den Auslöser zurück
    await go('view-todos', 'ToDos');
    await page.focus('#todoNewBtn');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.getElementById('modal-todo')?.open);
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      const w = await where();
      assert.ok(w.inDialog || w.id === '', `Fokus außerhalb des Dialogs: ${w.id}`);
    }
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.activeElement?.id === 'todoNewBtn');
    assert.deepEqual(errors, []);
  },
);

t('Erstes Öffnen ohne Daten: Willkommen-Dialog statt Fehler', async () => {
  await open({});
  assert.deepEqual(errors, []);
  await page.waitForFunction(() => document.getElementById('modal-settings')?.open);
});

t('Manifest und Icons sind erreichbar', async () => {
  await open();
  const m = await (await page.request.get(base + 'manifest.json')).json();
  assert.ok(m.name && m.start_url && m.icons?.length);
  for (const i of m.icons)
    assert.equal(
      (await page.request.get(new URL(i.src, base + 'manifest.json').href)).status(),
      200,
      i.src,
    );
});

t('Service Worker: Datei ist erreichbar und enthält die App-Version im Cache-Namen', async () => {
  await open();
  const sw = await (await page.request.get(base + 'sw.js')).text();
  const ver = await page.evaluate(() => self.APP_VERSION);
  assert.match(ver, /^v\d+$/);
  assert.ok(/APP_VERSION|CACHE/.test(sw));
});

t('Reise teilen: Kurzlink (verschlüsselt) mit QR-Code, Empfänger sieht die Reise', async () => {
  await open();
  const store = new Map();
  let uploaded = null;
  await page.route('**/api/share**', async (r) => {
    const req = r.request(),
      id = new URL(req.url()).pathname.split('/')[3];
    if (req.method() === 'POST') {
      uploaded = req.postDataBuffer();
      store.set('abcdefghijklmnop', uploaded);
      return r.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ id: 'abcdefghijklmnop' }),
      });
    }
    const b = store.get(id);
    return b
      ? r.fulfill({ contentType: 'application/octet-stream', body: b })
      : r.fulfill({ status: 404, body: '{}' });
  });
  await go('view-settings', 'Einstellungen');
  await page.click('#btnShareTrip');
  await page.waitForFunction(() => document.getElementById('share-link')?.value.includes('#s='));
  const link = await page.locator('#share-link').inputValue();
  assert.ok(link.length < 120, 'Link ist kurz: ' + link.length);
  await page.waitForFunction(() => !document.getElementById('share-qr').hidden);
  assert.ok(
    uploaded && !uploaded.toString('latin1').includes('Tokio'),
    'Server bekommt nur Chiffretext',
  );
  // Empfänger: neuer Kontext, gleicher Speicher
  await ctx.close();
  await open({});
  await page.route('**/api/share**', (r) => {
    const b = store.get(new URL(r.request().url()).pathname.split('/')[3]);
    return b
      ? r.fulfill({ contentType: 'application/octet-stream', body: b })
      : r.fulfill({ status: 404, body: '{}' });
  });
  await page.evaluate(
    (h) => {
      location.hash = h;
    },
    link.slice(link.indexOf('#')),
  );
  await page.waitForFunction(() => document.getElementById('modal-share-import')?.open);
  assert.match(
    await page.locator('#modal-share-import').innerText(),
    /“Japan im Herbst”[\s\S]*3 stops/,
  );
  assert.deepEqual(errors, []);
});

t('Stationen: Etappen-Symbol und Links folgen dem Verkehrsmittel (Mietwagen ≠ Zug)', async () => {
  await open();
  await go('view-places', '');
  const legs = page.locator('#placesList .transit-leg:not(.transit-leg--end)');
  // Osaka: Mietwagen -> Auto-Symbol, kein Zug-Planer, Route für Auto
  const osaka = legs.nth(1);
  await osaka.locator(':scope > summary').click();
  await osaka.locator('.transit-routes > summary').click();
  assert.equal(await osaka.locator(':scope > summary .ph-car').count(), 1);
  assert.equal(await osaka.locator(':scope > summary .ph-train-simple').count(), 0);
  assert.match(await osaka.innerText(), /Route in Google Maps \(Auto\)/);
  assert.doesNotMatch(await osaka.innerText(), /Jorudan/);
  // Kyoto: Zug -> Zug-Symbol und Zug-Planer
  const kyoto = legs.nth(0);
  await kyoto.locator(':scope > summary').click();
  await kyoto.locator('.transit-routes > summary').click();
  assert.equal(await kyoto.locator(':scope > summary .ph-train-regional').count(), 1);
  assert.match(await kyoto.innerText(), /Jorudan/);
});

t('Stationen: ein Dialog für Transportmittel und Buchung', async () => {
  await open();
  await go('view-places', '');
  const leg = page.locator('#placesList .transit-leg:not(.transit-leg--end)').nth(0);
  await leg.locator(':scope > summary').click();
  assert.equal(await leg.locator('.transit-edit').count(), 1, 'ein Knopf statt zwei');
  await leg.locator('.transit-edit').click();
  await page.waitForFunction(() => document.getElementById('modal-transit').open);
  assert.match(await page.locator('#modal-transit-title').innerText(), /Transport und Buchung/);
  assert.equal(await page.locator('#transit-modes .chip.active').getAttribute('data-mode'), 'Zug');
  await page.click('#transit-modes .chip[data-mode="Bus"]');
  assert.match(await page.locator('label[for="transit-train"]').innerText(), /Linie/);
  await page.fill('#transit-tdetail', 'Express');
  await page.click('#transit-save');
  const places = await page.evaluate(() => JSON.parse(localStorage.getItem('tp_places')));
  assert.equal(places[1].transport, 'Bus · Express');
  assert.deepEqual(errors, []);
});

t('Stationen: beim Öffnen zur aktuellen Station gescrollt', async () => {
  const seed = FIXTURE();
  const ps = JSON.parse(seed.tp_places);
  for (let k = 4; k <= 12; k++)
    ps.push({ id: k, name: 'Ort ' + k, nights: 2, lat: 35 + k / 10, lng: 136 });
  seed.tp_places = JSON.stringify(ps);
  seed.tp_start = day(-20); // 4+3+2+2+2+2+2+2 = 19 Nächte vorbei → aktuelle Station weit unten
  await open(seed);
  await go('view-home', 'Start');
  await go('view-places', '');
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => {
    const list = document.getElementById('placesList');
    const cur = list.querySelector('.place-card.station.is-current').getBoundingClientRect();
    const box = list.getBoundingClientRect();
    return {
      scrolled: list.scrollTop,
      inView: cur.top >= box.top && cur.top < box.top + box.height / 2,
    };
  });
  assert.ok(r.scrolled > 100, JSON.stringify(r));
  assert.ok(r.inView, JSON.stringify(r));
  assert.deepEqual(errors, []);
});

t('Stationen: laufende Station markiert, Leerzustand mit nächstem Schritt', async () => {
  await open({ ...FIXTURE(), tp_start: day(-1) });
  await go('view-places', '');
  assert.match(
    await page
      .locator('#placesList .place-card.station >> nth=0')
      .locator('.station-status')
      .innerText(),
    /Du bist hier · Tag \d+ von \d+/i,
  );
  // Zurückgelegter Weg: Anreise rot nachgezogen, aktuelle Karte umrandet mit Tagesbalken, Rest offen
  const tl = await page.evaluate(() => ({
    arrPast: document.querySelector('#placesList .transit-leg--end').classList.contains('is-past'),
    curRing: getComputedStyle(document.querySelector('#placesList .place-card.station.is-current'))
      .boxShadow,
    bar: document.querySelectorAll('#placesList .stay-bar').length,
    pastLegs: document.querySelectorAll('#placesList .transit-leg.is-past').length,
    pastStations: document.querySelectorAll('#placesList .place-card.station.is-past').length,
  }));
  assert.equal(tl.arrPast, true);
  assert.match(tl.curRing, /1\.5px/);
  assert.equal(tl.bar, 1);
  assert.equal(tl.pastLegs, 1);
  assert.equal(tl.pastStations, 0);
  await page.evaluate(() => {
    places = [];
    saveData();
    renderPlaces();
  });
  assert.equal(await page.locator('#placesList .station-empty .empty-cta').count(), 1);
  assert.deepEqual(errors, []);
});

t(
  'Navigation: keine untere Leiste, alles über das Seitenmenü; Zurück zur Startseite, Packliste nur auf Start',
  async () => {
    await open();
    assert.equal(
      await page.locator('#bottomNav, .bottom-nav').count(),
      0,
      'keine untere Leiste mehr',
    );
    await page.click('#menuBtn');
    await page.click('#menu-places');
    await page.waitForFunction(() =>
      document.getElementById('view-places').classList.contains('active'),
    );
    assert.equal(await page.locator('#menu-places').getAttribute('aria-current'), 'page');
    await page.click('#menuBtn');
    await page.click('#menu-dayplan');
    await page.waitForFunction(() =>
      document.getElementById('view-dayplan').classList.contains('active'),
    );
    // Zurück führt zur vorigen Ansicht, dann zur Startseite (nicht aus der App)
    await page.goBack();
    await page.waitForFunction(() =>
      document.getElementById('view-places').classList.contains('active'),
    );
    await page.goBack();
    await page.waitForFunction(() =>
      document.getElementById('view-home').classList.contains('active'),
    );
    await page.click('#menuBtn');
    await page.waitForFunction(() =>
      document.getElementById('app').classList.contains('menu-open'),
    );
    assert.equal(
      await page.locator('#menu-pack').count(),
      0,
      'Packliste ist kein eigener Menüpunkt',
    );
    await page.click('#menu-home');
    await page.waitForFunction(
      () => !document.getElementById('app').classList.contains('menu-open'),
    );
    assert.equal(
      await page.locator('#packHandle').isVisible(),
      true,
      'Packliste liegt auf der Startseite',
    );
    // Plus-Knopf und Packliste nicht im Bereich der Gestenleiste
    await go('view-places', '');
    const fab = await page.locator('#view-places .fab').first().boundingBox();
    assert.ok(fab && fab.y + fab.height <= 844 - 16, JSON.stringify(fab));
    assert.deepEqual(errors, []);
  },
);

t('Navigation: neue Reise per Formular, Route-Dialog fragt fehlendes Land selbst', async () => {
  await open();
  await go('view-settings', 'Einstellungen');
  await page.evaluate(() => {
    tripNewFromSettings();
  });
  await page.waitForFunction(() => document.getElementById('modal-asktext').open);
  await page.click('#asktext-ok');
  assert.equal(await page.locator('#asktext-err').isVisible(), true, 'Fehler am Feld');
  assert.equal(await page.locator('#asktext-input').getAttribute('aria-invalid'), 'true');
  await page.click('#asktext-cancel');
  // Route-Dialog ohne Reiseland zeigt ein Landfeld
  await page.evaluate(() => {
    tripCountry = '';
    openRouteWizard();
  });
  assert.equal(await page.locator('#rw-country-wrap').isVisible(), true);
  assert.deepEqual(errors, []);
});

t('Start: Einstiegs-Schritte haken sich ab und lassen sich ausblenden', async () => {
  await open({
    tp_onboarded: '1',
    tp_start: day(5),
    tp_tripname: 'Test',
    tp_tripcountry: 'Japan',
    tp_tripcountry_manual: '1',
    tp_crawled: '1',
    tp_places: '[]',
    tp_acts: '[]',
  });
  assert.equal(await page.locator('#homeSteps').isVisible(), true);
  assert.equal(await page.locator('#homeSteps li.done').count(), 1);
  await page.click('#homeSteps .link-btn');
  assert.equal(await page.locator('#homeSteps').isVisible(), false);
  assert.deepEqual(errors, []);
});

t(
  'Layout: Startseite läuft bei vielen Stationen und langen Namen nicht über den Bildschirm',
  async () => {
    const names = [
      'Tokyo',
      'Fukuoka',
      'Kumamoto',
      'Miyazaki',
      'Kagoshima',
      'Osaka',
      'Kyoto',
      'Nara',
      'Kobe',
      'Himeji',
      'Hiroshima',
      'Nagoya',
      'Sapporo',
      'Sendai',
      'Nagano',
    ];
    const seed = {
      ...FIXTURE(),
      tp_places: JSON.stringify(
        names.map((n, i) => ({
          id: i + 1,
          name: n,
          nights: 2,
          lat: 35 - i * 0.3,
          lng: 139 - i * 0.3,
          hotel: 'Hotel Tokyo Trip Ueno Nishi Nippori Annex',
          hotelLat: 35,
          hotelLng: 139,
          transport: i ? 'Zug' : 'Flug',
        })),
      ),
    };
    await open(seed);
    for (const w of [360, 411]) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.waitForTimeout(150);
      const m = await page.evaluate(() => {
        const h = document.querySelector('.home-scroll');
        return { sw: h.scrollWidth, cw: h.clientWidth };
      });
      assert.ok(m.sw <= m.cw + 1, `Startseite bei ${w}px zu breit: ${m.sw} > ${m.cw}`);
      // Handy: eine Spalte, die Karten nutzen die volle Breite
      const wide = await page.evaluate(() => {
        const c = document.querySelector('#homeStats .stat-card'),
          h = document.querySelector('.home-scroll');
        return (
          c.getBoundingClientRect().width > h.clientWidth * 0.2 &&
          document.getElementById('homeNext').getBoundingClientRect().width > h.clientWidth * 0.8
        );
      });
      assert.ok(wide, `Startseite bei ${w}px nicht einspaltig`);
    }
    assert.deepEqual(errors, []);
  },
);

t('Aktivitäten: Neu-laden-Symbol sitzt mittig im Knopf', async () => {
  await open();
  await go('view-activities', 'Aktivitäten');
  const off = await page.evaluate(() => {
    const b = document.getElementById('activitiesFab').getBoundingClientRect(),
      i = document.querySelector('#activitiesFab svg').getBoundingClientRect();
    return {
      dx: Math.abs(b.left + b.width / 2 - (i.left + i.width / 2)),
      dy: Math.abs(b.top + b.height / 2 - (i.top + i.height / 2)),
      w: i.width,
      h: i.height,
    };
  });
  assert.ok(off.dx <= 1 && off.dy <= 1, `Symbol nicht mittig: ${off.dx}/${off.dy}`);
  assert.equal(off.w, off.h, 'Symbol-Box ist quadratisch');
  // Während der Drehung bleibt der Mittelpunkt an derselben Stelle (kein Eiern)
  await page.evaluate(() => document.getElementById('activitiesFab').classList.add('spinning'));
  const centers = [];
  for (let k = 0; k < 4; k++) {
    await page.waitForTimeout(130);
    centers.push(
      await page.evaluate(() => {
        const r = document.querySelector('#activitiesFab svg').getBoundingClientRect(),
          b = document.getElementById('activitiesFab').getBoundingClientRect();
        return [
          r.left + r.width / 2 - (b.left + b.width / 2),
          r.top + r.height / 2 - (b.top + b.height / 2),
        ];
      }),
    );
  }
  const spread = Math.max(...centers.map((c) => Math.hypot(c[0], c[1])));
  assert.ok(
    spread < 0.5,
    `Symbol weicht beim Drehen von der Knopfmitte ab um ${spread.toFixed(2)} px`,
  );
  assert.deepEqual(errors, []);
});

t('Währungsrechner: Schnellbeträge rechnen um, Kursverlauf zeigt 30 Tage', async () => {
  await open();
  await go('view-currency', 'Währungsrechner');
  await page.evaluate(() => {
    fxFrom = 'EUR';
    fxTo = 'JPY';
    saveFxCcyPrefs();
    renderFxSelects();
    renderFxChips();
    refreshFxHistory();
    fxConvert('from');
  });
  await page.waitForFunction(
    () =>
      !document.getElementById('fxHistory').hidden &&
      document.querySelector('#fxHistoryChart .fx-line'),
  );
  const chips = await page.locator('#fxChips .chip-sm').allInnerTexts();
  assert.deepEqual(chips, ['10 EUR', '50 EUR', '100 EUR', '500 EUR']);
  await page.evaluate(() => {
    fxFrom = 'JPY';
    fxTo = 'EUR';
    saveFxCcyPrefs();
    renderFxSelects();
    renderFxChips();
    refreshFxHistory();
    fxConvert('from');
  });
  await page.waitForFunction(() => document.querySelector('#fxHistoryChart .fx-line'));
  assert.equal((await page.locator('#fxChips .chip-sm').allInnerTexts())[1], '5.000 JPY');
  await page.locator('#fxChips .chip-sm').nth(1).click();
  assert.equal(await page.locator('#fxFromAmt').inputValue(), '5000');
  assert.notEqual(await page.locator('#fxToAmt').inputValue(), '');
  assert.equal(await page.locator('#fxHistoryMeta').innerText(), ''); // Hoch/Tief/Veränderung entfallen
  assert.deepEqual(errors, []);
});

t('Kursverlauf: Achsen und Tipp-Anzeige für einzelne Tage, ohne Hoch/Tief', async () => {
  await open();
  await go('view-currency', 'Währungsrechner');
  await page.evaluate(() => {
    fxFrom = 'EUR';
    fxTo = 'JPY';
    saveFxCcyPrefs();
    renderFxSelects();
    refreshFxHistory();
  });
  await page.waitForFunction(() => document.querySelector('#fxHistoryChart .fx-line'));
  assert.equal(await page.locator('#fxHistoryChart .fx-axis').count(), 6);
  assert.equal((await page.locator('#fxHistoryMeta').innerText()).trim(), ''); // ohne Hoch/Tief/Veränderung (seit v379)
  const box = await page.locator('#fxHistoryChart svg').boundingBox();
  await page.mouse.click(box.x + box.width * 0.9, box.y + box.height / 2);
  assert.match(await page.locator('#fxReadout').innerText(), /1 EUR = .* JPY/);
  assert.deepEqual(errors, []);
});

// ─── Cloud-Sync mit Verschlüsselung gegen ein nachgebautes Google Drive ─────
function fakeDrive() {
  const files = new Map();
  let n = 0;
  const stamp = () => new Date(Date.now() + ++n * 1000).toISOString();
  return {
    files,
    async handle(route) {
      const req = route.request(),
        u = new URL(req.url()),
        m = req.method();
      const json = (body, status = 200) =>
        route.fulfill({
          status,
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          body: JSON.stringify(body),
        });
      if (m === 'OPTIONS')
        return route.fulfill({
          status: 204,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-headers': '*',
            'access-control-allow-methods': '*',
          },
        });
      const id = u.pathname.split('/files/')[1];
      if (u.pathname.startsWith('/upload/') && m === 'PATCH') {
        const f = files.get(id);
        if (!f) return json({ error: { message: 'nicht gefunden' } }, 404);
        f.body = req.postDataBuffer() || Buffer.alloc(0);
        f.modifiedTime = stamp();
        return json({ id, modifiedTime: f.modifiedTime });
      }
      if (!id && m === 'POST') {
        const nid = 'f' + ++n;
        files.set(nid, {
          name: JSON.parse(req.postData()).name,
          body: Buffer.alloc(0),
          modifiedTime: stamp(),
        });
        return json({ id: nid });
      }
      if (!id && m === 'GET') {
        const q = u.searchParams.get('q') || '';
        const eq = /name='([^']+)'/.exec(q),
          has = /name contains '([^']+)'/.exec(q);
        const out = [...files]
          .filter(([, f]) => (eq ? f.name === eq[1] : has ? f.name.includes(has[1]) : true))
          .map(([fid, f]) => ({ id: fid, name: f.name, modifiedTime: f.modifiedTime }));
        return json({ files: out });
      }
      const f = files.get(id);
      if (!f) return json({ error: { message: 'nicht gefunden' } }, 404);
      if (m === 'DELETE') {
        files.delete(id);
        return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
      }
      if (u.searchParams.get('alt') === 'media')
        return route.fulfill({
          status: 200,
          contentType: 'application/octet-stream',
          headers: { 'access-control-allow-origin': '*' },
          body: f.body,
        });
      return json({ id, modifiedTime: f.modifiedTime });
    },
  };
}
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
async function openWithDrive(drive, seed) {
  await open(seed);
  await page.route(/^https:\/\/www\.googleapis\.com\//, (r) => drive.handle(r));
  await page.evaluate(() => {
    localStorage.setItem('tp_sync_token', JSON.stringify({ token: 't', exp: Date.now() + 3600e3 }));
    localStorage.setItem('tp_sync_meta', JSON.stringify({ enabled: true }));
  });
}
// Worker-Endpunkt /api/places nachstellen: handlers = { 'otm.radius': q => Antwort, … }. Der Status meldet genau
// die Dienste der Handler als eingerichtet; andere Abfragen antworten 501 wie ein Worker ohne Secret.
async function fakeWorker(handlers) {
  const provs = new Set(Object.keys(handlers).map((k) => k.split('.')[0]));
  await page.route(/\/api\/places\?/, async (r) => {
    const q = new URL(r.request().url()).searchParams,
      op = q.get('p');
    const reply = (body, status = 200) =>
      r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (op === 'status')
      return reply(
        Object.fromEntries(
          ['google', 'mapbox', 'otm', 'geoapify', 'yelp', 'ta', 'mapillary'].map((x) => [
            x,
            provs.has(x),
          ]),
        ),
      );
    return handlers[op] ? reply(await handlers[op](q)) : reply({ error: 'not configured' }, 501);
  });
  // Beim Start liefen Abfragen ins Leere (Testserver ohne Worker, fremde Hosts abgefangen) – Zustand zurücksetzen
  await page.evaluate(() => {
    serverProvP = null;
    serverOff.clear();
    directOff.clear();
  });
}
const enterPw = async (pw, twice) => {
  await page.waitForFunction(() => document.getElementById('modal-vault-pw')?.open);
  await page.fill('#vault-pw-1', pw);
  if (twice) await page.fill('#vault-pw-2', pw);
  await page.click('#vault-pw-ok');
};

// Vollständiges Backup erstellen und die Datei lesen. Kommt kein Download, nennt der Fehler, was die App zeigt.
const saveFullBackup = async (pw) => {
  const seen = [];
  const note = (d) => {
    seen.push(d.message());
    d.dismiss().catch(() => {}); // wie ohne Zuhörer
  };
  page.on('dialog', note);
  const dl = page.waitForEvent('download').catch(() => null);
  await page.click('[data-expand="set-p-full"]'); // Abschnitt „Alles sichern, verschlüsselt“ aufklappen
  await page.click('#btnFullBackup');
  await enterPw(pw, true).catch(() => {});
  const file = await dl;
  if (!file) {
    const ui = await page.evaluate(() => ({
      dialog: [...document.querySelectorAll('dialog[open]')].map((d) => d.innerText.slice(0, 200)),
      toasts: [...document.querySelectorAll('.sys-toast')].map((t) => t.textContent),
      panel: document.getElementById('set-p-full')?.className,
    }));
    assert.fail(`kein Download: ${JSON.stringify({ ...ui, seen, errors })}`);
  }
  page.off('dialog', note);
  return fs.readFileSync(await file.path());
};
// Wiederherstellen lädt die Seite neu: aufs neue Dokument warten, nicht nur auf die schon geschriebenen Daten
const markPage = () => page.evaluate(() => (window.__altesDokument = true));
const pageReloaded = async () => {
  await page.waitForFunction(() => !window.__altesDokument && window.lazyLoaded === true);
};

t(
  'Cloud: Sync-Passwort verschlüsselt Reisedaten und Dokumente, zweites Gerät entsperrt sie',
  async () => {
    const drive = fakeDrive();
    await openWithDrive(drive);
    assert.equal((await page.evaluate(() => TripPlannerSync.syncNow())).action, 'created');
    const tripFile = () =>
      [...drive.files.values()].find((f) => f.name === 'trip-planer-sync.json');
    assert.match(tripFile().body.toString(), /Tokio/); // vorher: lesbar

    // Dokument anlegen, dann Verschlüsselung einrichten
    await go('view-documents', 'Dokumente');
    await page.click('[data-doc-add]');
    await page.setInputFiles('#docFileInput', {
      name: 'pass.png',
      mimeType: 'image/png',
      buffer: PNG,
    });
    await page.fill('#doc-title', 'Reisepass Geheim');
    await page.click('#docSaveBtn');
    await page.locator('.doc-item').waitFor();
    await go('view-settings', 'Einstellungen');
    await page.click('[data-expand="set-p-cloud"]'); // Abschnitt „Cloud (Google Drive)“ aufklappen
    await page.click('#btnVaultSetup');
    await enterPw('korrekt-pferd-batterie', true);
    await page.waitForFunction(() =>
      /Vollständig synchronisiert: 1 Reise, 1 Dokument verschlüsselt/.test(
        document.getElementById('sync-status').textContent,
      ),
    );
    const body = tripFile().body.toString();
    assert.doesNotMatch(body, /Tokio/);
    assert.match(body, /"enc":2/); // Schlüsselpaar (seit v387)
    const docFile = [...drive.files.values()].find((f) => f.name.startsWith('tp-doc-main-'));
    assert.ok(docFile && docFile.body.length > 50);
    assert.equal(docFile.body.includes(Buffer.from('Reisepass Geheim')), false);
    assert.ok([...drive.files.values()].some((f) => f.name === 'tp-vault.json'));
    assert.deepEqual(errors, []);
    await ctx.close();

    // Zweites Gerät: leerer Speicher, falsches und dann richtiges Passwort
    await openWithDrive(drive, { tp_onboarded: '1' });
    const done = page.evaluate(() => TripPlannerSync.connect());
    await enterPw('falsch-falsch', false);
    await page.waitForFunction(() => /Falsches Passwort/.test(document.body.innerText));
    await enterPw('korrekt-pferd-batterie', false);
    await done.catch(() => {}); // die App lädt nach dem Übernehmen neu
    await page.waitForFunction(
      () =>
        /Tokio/.test(localStorage.getItem('tp_places') || '') &&
        typeof switchView === 'function' &&
        window.TripPlannerSync &&
        document.getElementById('hero-num')?.innerText !== '–',
    );
    await page.waitForTimeout(1200);
    assert.match(await page.evaluate(() => JSON.stringify(places)), /Tokio/); // Stand ist wirklich in der App, nicht nur im Speicher
    await page.evaluate(() => TripPlannerSync.syncDocs());
    await page.evaluate(() => switchView('view-documents', 'Dokumente'));
    await page.locator('.doc-item').waitFor();
    assert.match(await page.locator('.doc-item').innerText(), /Reisepass Geheim/);

    // Löschen auf Gerät 2 entfernt die Datei in der Cloud
    await page.click('[data-doc-del]');
    await page.waitForFunction(() => !document.querySelector('.doc-item'));
    await page.evaluate(() => TripPlannerSync.syncDocs());
    assert.equal(
      [...drive.files.values()].some((f) => f.name.startsWith('tp-doc-main-')),
      false,
    );
  },
);

t(
  'Vollständiges Backup: verschlüsselte Datei enthält Dokumente und lässt sich wiederherstellen',
  async () => {
    await open();
    await go('view-documents', 'Dokumente');
    await page.click('[data-doc-add]');
    await page.setInputFiles('#docFileInput', {
      name: 'pass.png',
      mimeType: 'image/png',
      buffer: PNG,
    });
    await page.fill('#doc-title', 'Ticket Geheim');
    await page.click('#docSaveBtn');
    await page.locator('.doc-item').waitFor();
    await go('view-settings', 'Einstellungen');
    const bytes = await saveFullBackup('backup-passwort');
    assert.equal(bytes.subarray(0, 5).toString(), 'TPBK2');
    assert.equal(bytes.includes(Buffer.from('Tokio')), false);
    assert.equal(bytes.includes(Buffer.from('Ticket Geheim')), false);
    await ctx.close();

    await open({ tp_onboarded: '1' });
    await go('view-settings', 'Einstellungen');
    page.on('dialog', (d) => d.accept());
    await page.setInputFiles('#importFileInput', {
      name: 'x.tpbackup',
      mimeType: 'application/octet-stream',
      buffer: bytes,
    });
    await markPage();
    await enterPw('backup-passwort', false);
    await page.waitForFunction(() => /Tokio/.test(localStorage.getItem('tp_places') || ''));
    await pageReloaded();
    await page.evaluate(() => switchView('view-documents', 'Dokumente'));
    await page.locator('.doc-item').waitFor();
    assert.match(await page.locator('.doc-item').innerText(), /Ticket Geheim/);
  },
);

t('Buchungsbestätigung: Hotelname wird gelesen und in die Station übernommen', async () => {
  await open();
  await go('view-places', 'Stationen');
  await page.evaluate(() => {
    window.Tesseract = {
      recognize: async () => ({
        data: { text: 'Booking confirmed\nHotel: Hotel Gracery Shinjuku\nCheck-in 18.11.' },
      }),
    };
  });
  const dialogs = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    d.accept();
  });
  const card = page.locator('#placesList .place-card.station >> nth=0');
  await card.locator('.station-head').click();
  await card.locator('.att-add').click();
  await page.waitForFunction(() => document.getElementById('modal-doc').open);
  await page.setInputFiles('#docFileInput', {
    name: 'buchung.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await page.fill('#doc-title', 'Hotelbestätigung');
  await page.click('#docSaveBtn');
  // Prüfdialog statt stillem Eintragen: Name vorbefüllt, änderbar
  const review = page.locator('#modal-booking-review');
  await review.locator('[data-br="ok"]').waitFor({ timeout: 15000 });
  assert.equal(await review.locator('#br-hotel').inputValue(), 'Hotel Gracery Shinjuku');
  await review.locator('[data-br="ok"]').click();
  await page.waitForFunction(() => (places[0].hotel || '').includes('Gracery Shinjuku'), null, {
    timeout: 15000,
  });
  assert.equal(await page.evaluate(() => places[0].hotel), 'Hotel Gracery Shinjuku');
  assert.equal(dialogs.length, 0);
  assert.deepEqual(errors, []);
});

t('Buchungen an Stationen: erneut lesen und wieder entfernen', async () => {
  await open();
  await go('view-places', 'Stationen');
  await page.evaluate(() => {
    window.Tesseract = {
      recognize: async () => ({ data: { text: 'Hotel: Hotel Gracery Shinjuku' } }),
    };
  });
  page.on('dialog', (d) => d.accept());
  const card = () => page.locator('#placesList .place-card.station >> nth=0');
  await card().locator('.station-head').click();
  await card().locator('.att-add').click();
  await page.waitForFunction(() => document.getElementById('modal-doc').open);
  await page.setInputFiles('#docFileInput', {
    name: 'buchung.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await page.fill('#doc-title', 'Hotelbestätigung');
  await page.click('#docSaveBtn');
  await page.locator('#modal-booking-review [data-br="ok"]').click({ timeout: 15000 });
  await page.waitForFunction(() => places[0].hotel === 'Hotel Gracery Shinjuku', null, {
    timeout: 15000,
  });
  // Erneut lesen: neue Schreibweise im Text, Name wird nach Rückfrage ersetzt
  await page.evaluate(() => {
    window.Tesseract = {
      recognize: async () => ({ data: { text: 'Hotel: Hotel Gracery Shinjuku Tokyo' } }),
    };
  });
  await card().locator('.att-menu').click();
  await card().locator('[data-att-scan]').click();
  await page.locator('#modal-booking-review [data-br="ok"]').click({ timeout: 15000 });
  await page.waitForFunction(() => places[0].hotel === 'Hotel Gracery Shinjuku Tokyo', null, {
    timeout: 15000,
  });
  // Entfernen: Bestätigung verschwindet aus der Station
  assert.equal(await card().locator('.att-pill').count(), 1);
  // Die Liste wird nach dem Lesen neu gezeichnet; Menü erst öffnen, wenn es sichtbar bleibt.
  await card().locator('.att-menu').click();
  await card()
    .locator('.att-del')
    .waitFor({ state: 'visible', timeout: 1500 })
    .catch(() => card().locator('.att-menu').click());
  await card().locator('.att-del').click();
  await page.waitForFunction(
    () => !document.querySelector('#placesList .place-card.station .att-pill'),
    null,
    { timeout: 5000 },
  );
  assert.deepEqual(errors, []);
});

t('Anreise: Flugdaten aus der Bestätigung werden eingetragen, Pille zum Entfernen', async () => {
  await open();
  await go('view-places', 'Stationen');
  await page.evaluate(() => {
    window.Tesseract = {
      recognize: async () => ({
        data: { text: 'Flugnummer LH716\nAbflug 10:15\nFrankfurt - Tokio' },
      }),
    };
  });
  page.on('dialog', (d) => d.accept());
  const arrival = page.locator('#placesList .transit-leg--end >> nth=0');
  await arrival.locator('summary').click();
  await arrival.locator('.att-add').click();
  await page.waitForFunction(() => document.getElementById('modal-doc').open);
  await page.setInputFiles('#docFileInput', {
    name: 'flug.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await page.fill('#doc-title', 'Flugbestätigung');
  await page.click('#docSaveBtn');
  await page.locator('#modal-booking-review [data-br="ok"]').click({ timeout: 15000 });
  await page.waitForFunction(() => places[0].transit && places[0].transit.dep === '10:15', null, {
    timeout: 15000,
  });
  assert.equal(await page.evaluate(() => places[0].transit.train), 'LH 716');
  // Entfernen über die Pille
  await page
    .locator('#placesList .transit-leg--end >> nth=0')
    .locator('.att-pill .att-menu')
    .click();
  // Das Menü darf nicht vom Pillen-Rahmen abgeschnitten werden: der Knopf muss an seiner Mitte treffbar sein.
  const delBox = await page
    .locator('#placesList .transit-leg--end >> nth=0')
    .locator('.att-pill .att-del')
    .boundingBox();
  assert.ok(delBox, 'Menü ist sichtbar');
  const hit = await page.evaluate(
    ([x, y]) => {
      const el = document.elementFromPoint(x, y);
      return !!el?.closest('.att-del');
    },
    [delBox.x + delBox.width / 2, delBox.y + delBox.height / 2],
  );
  assert.equal(hit, true, 'Menü-Knopf ist nicht abgeschnitten');
  await page
    .locator('#placesList .transit-leg--end >> nth=0')
    .locator('.att-pill .att-del')
    .click();
  await page.waitForFunction(
    () => !document.querySelector('#placesList .transit-leg--end .att-pill'),
    null,
    { timeout: 5000 },
  );
  assert.deepEqual(errors, []);
});

t('Verbindung: Flug zeigt Flugnummer und Abflug statt Zug', async () => {
  await open();
  await go('view-places', 'Stationen');
  const arrival = page.locator('#placesList .transit-leg--end >> nth=0');
  await arrival.locator('summary').click();
  await arrival.locator('.transit-edit').click();
  await page.waitForFunction(() => document.getElementById('modal-transit')?.open);
  assert.equal(await page.locator('label[for="transit-train"]').innerText(), 'Flugnummer');
  assert.equal(await page.locator('label[for="transit-dep"]').innerText(), 'Abflug');
  await page.click('#transit-cancel');
  assert.deepEqual(errors, []);
});

t('Flug: Terminal, Gate und Sitz sind eigene Felder und werden getrennt gespeichert', async () => {
  await open();
  await go('view-places', 'Stationen');
  const arrival = page.locator('#placesList .transit-leg--end >> nth=0');
  await arrival.locator('summary').click();
  await arrival.locator('.transit-edit').click();
  await page.waitForFunction(() => document.getElementById('modal-transit')?.open);
  assert.equal(await page.locator('#transit-terminal-wrap').isVisible(), true);
  assert.equal(await page.locator('#transit-gate-wrap').isVisible(), true);
  await page.fill('#transit-train', 'JL 407');
  await page.fill('#transit-dep', '10:40');
  await page.fill('#transit-terminal', '2');
  await page.fill('#transit-gate', '23');
  await page.fill('#transit-seat', '18K');
  await page.click('#transit-save');
  await page.waitForFunction(() => places[0].transit && places[0].transit.seat === '18K');
  const tr = await page.evaluate(() => places[0].transit);
  assert.equal(tr.terminal, '2');
  assert.equal(tr.gate, '23');
  assert.equal(tr.seat, '18K');
  assert.deepEqual(errors, []);
});

t('Buchung als PDF: Tipp öffnet die Anzeige in der App (ohne Netz mit Ausweg)', async () => {
  await open();
  await go('view-places', 'Stationen');
  const card = () => page.locator('#placesList .place-card.station >> nth=0');
  await card().locator('.station-head').click();
  await card().locator('.att-add').click();
  await page.waitForFunction(() => document.getElementById('modal-doc').open);
  await page.setInputFiles('#docFileInput', {
    name: 'buchung.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
  });
  await page.fill('#doc-title', 'Hotelbuchung PDF');
  await page.click('#docSaveBtn');
  await card().locator('.att-open').waitFor();
  await card().locator('.att-open').click();
  await page.waitForFunction(() => document.getElementById('modal-doc-viewer').open);
  assert.equal(await page.locator('#docViewerTitle').innerText(), 'Hotelbuchung PDF');
  // pdf.js ist im Test nicht erreichbar: Hinweis und Ausweg statt eines leeren Bildschirms
  await page.locator('#docPdfExternal').waitFor();
  assert.deepEqual(errors, []);
});

t('Aktivitäten: weit entfernte Treffer fallen weg, Liste nächste zuerst', async () => {
  const seed = FIXTURE();
  const acts = JSON.parse(seed.tp_acts);
  // Kyoto-Hotel liegt bei 35.0094/135.76. Busan (~460 km) ist ein automatischer Treffer und muss raus;
  // ein weit entfernter Favorit bleibt erhalten.
  acts.push(
    {
      id: 21,
      topPlace: 'Kyoto',
      type: '🏯 Sehenswürdigkeit',
      title: 'Gamcheon Kulturdorf Busan',
      desc: 'Busan',
      lat: 35.0975,
      lng: 129.0106,
      favorite: false,
      day: '',
      dayOrder: 0,
      time: '',
    },
    {
      id: 22,
      topPlace: 'Kyoto',
      type: '🏯 Sehenswürdigkeit',
      title: 'Kinkaku-ji',
      desc: 'Tempel',
      lat: 35.0394,
      lng: 135.7292,
      favorite: false,
      day: '',
      dayOrder: 0,
      time: '',
    },
    {
      id: 23,
      topPlace: 'Kyoto',
      type: '🏯 Sehenswürdigkeit',
      title: 'Nishiki Markt',
      desc: 'Markt',
      lat: 35.005,
      lng: 135.7649,
      favorite: false,
      day: '',
      dayOrder: 0,
      time: '',
    },
    {
      id: 24,
      topPlace: 'Kyoto',
      type: '🏯 Sehenswürdigkeit',
      title: 'Lieblingsort weit weg',
      desc: 'Favorit',
      lat: 35.1,
      lng: 129.0,
      favorite: true,
      day: '',
      dayOrder: 0,
      time: '',
    },
  );
  seed.tp_acts = JSON.stringify(acts);
  await open(seed);
  assert.equal(
    await page.evaluate(() => acts.some((a) => a.title.includes('Busan'))),
    false,
    'Busan-Treffer wurde entfernt',
  );
  assert.equal(
    await page.evaluate(() => acts.some((a) => a.title === 'Lieblingsort weit weg')),
    true,
    'Favorit bleibt',
  );
  await go('view-activities', 'Aktivitäten');
  await page.evaluate(() => setFilter('Kyoto'));
  const titles = await page.locator('#activitiesList .act-title').allInnerTexts();
  // Nishiki (~0,7 km vom Hotel) vor Kinkaku-ji (~4 km) vor Fushimi Inari (~5 km), Favorit weit weg zuletzt.
  assert.deepEqual(
    titles.filter((x) =>
      ['Nishiki Markt', 'Kinkaku-ji', 'Fushimi Inari', 'Lieblingsort weit weg'].includes(x),
    ),
    ['Nishiki Markt', 'Kinkaku-ji', 'Fushimi Inari', 'Lieblingsort weit weg'],
  );
  assert.match(
    await page.locator('#activitiesList .act-card').first().locator('.act-type').innerText(),
    /vom Hotel/,
  );
  assert.deepEqual(errors, []);
});

t(
  'Aktivitäten: deutscher Titel aus Wikidata/deutscher Wikipedia, sonst Originalname – keine Maschinenübersetzung',
  async () => {
    const seed = FIXTURE();
    const ac = JSON.parse(seed.tp_acts);
    ac.find((x) => x.title === 'Fushimi Inari').wikidata = 'Q1150917';
    ac.find((x) => x.title === 'Senso-ji Tempel').titleDe = 'Der Tempel des Sensō'; // alte Maschinenübersetzung
    seed.tp_acts = JSON.stringify(ac);
    await open(seed);
    let translated = 0;
    await page.route(/translate\.googleapis\.com|\/api\/translate$|mymemory/, (r) => {
      translated++;
      r.abort();
    });
    await page.route(/wikidata\.org/, (r) =>
      r.fulfill({
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({
          entities: {
            Q1150917: {
              sitelinks: { dewiki: { title: 'Fushimi Inari-Taisha' } },
              labels: { de: { value: 'Fushimi-Inari-Schrein' } },
            },
          },
        }),
      }),
    );
    assert.equal(
      await page.evaluate(() => acts.find((a) => a.title === 'Senso-ji Tempel').titleDe),
      undefined,
      'alte Übersetzung verworfen',
    );
    await page.evaluate(() => translateActTitles());
    await page.waitForFunction(
      () => acts.find((a) => a.title === 'Fushimi Inari')?.titleDe === 'Fushimi Inari-Taisha',
      null,
      { timeout: 5000 },
    );
    assert.equal(translated, 0, 'keine Maschinenübersetzung für Titel');
    await go('view-activities', 'Aktivitäten');
    await page.evaluate(() => {
      setFilter('Tokio');
      renderActs();
    });
    assert.equal(
      await page
        .locator('#activitiesList .act-card', { hasText: 'Senso-ji' })
        .locator('.act-title')
        .innerText(),
      'Senso-ji Tempel',
    );
    await page.evaluate(() => {
      setFilter('Kyoto');
      renderActs();
    });
    assert.equal(
      await page
        .locator('#activitiesList .act-card', { hasText: 'Fushimi' })
        .locator('.act-title')
        .innerText(),
      'Fushimi Inari-Taisha',
    );
    // Bearbeiten zeigt den deutschen Titel und behält das Original
    await page.evaluate(() => openActivityDialog(acts.find((x) => x.title === 'Fushimi Inari')));
    assert.equal(await page.inputValue('#a-title'), 'Fushimi Inari-Taisha');
    await page.evaluate(() => saveActivityManual());
    assert.equal(
      await page.evaluate(
        () =>
          acts.filter((x) => x.title === 'Fushimi Inari' && x.titleDe === 'Fushimi Inari-Taisha')
            .length,
      ),
      1,
      'Original bleibt beim Speichern ohne Änderung',
    );
    assert.deepEqual(errors, []);
  },
);

t('Aktivitäten: fehlende Beschreibungen schreibt die KI', async () => {
  await open();
  let asked = null;
  await page.route(/\/api\/summarize$/, async (r) => {
    asked = JSON.parse(JSON.parse(r.request().postData() || '{}').prompt);
    const d = asked.map((x) => ({
      i: x.i,
      t: `${x.name} ist ein bekannter Ort in ${x.ort}, gut für einen Besuch.`,
    }));
    r.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ text: JSON.stringify({ d }) }),
    });
  });
  await resetAi();
  const ja =
    '水鏡天満宮（すいきょうてんまんぐう）は、福岡県福岡市中央区天神一丁目にある天満宮の1つである。';
  await page.evaluate((ja) => {
    acts.find((a) => a.title === 'Fushimi Inari').desc = ja;
    fillMissingDescs();
  }, ja);
  await page.waitForFunction(
    () => acts.find((a) => a.title === 'Fushimi Inari')?.desc.includes('bekannter Ort'),
    null,
    { timeout: 5000 },
  );
  assert.equal(
    asked.find((x) => x.original === 'Fushimi Inari').hinweis,
    ja,
    'fremdsprachiger Text geht als Quelle an die KI',
  );
  assert.equal(
    await page.evaluate(() => acts.find((a) => a.title === 'Fushimi Inari').descDe),
    true,
  );
  assert.deepEqual(
    asked.map((x) => x.original).sort(),
    ['Fushimi Inari', 'Senso-ji Tempel'],
    'Sehenswürdigkeiten ja, das Restaurant mit Kurzinfo nicht',
  );
  assert.deepEqual(errors, []);
});

t(
  'Aktivitäten: Aktualisieren lädt automatisch gefundene neu, Favoriten und Geplantes bleiben',
  async () => {
    const seed = FIXTURE();
    const acts = JSON.parse(seed.tp_acts);
    acts.push({
      id: 31,
      topPlace: 'Tokio',
      type: '🏯 Sehenswürdigkeit',
      title: 'Alter Treffer',
      desc: 'Alt',
      lat: 35.68,
      lng: 139.7,
      favorite: false,
      day: '',
      dayOrder: 0,
      time: '',
    });
    seed.tp_acts = JSON.stringify(acts);
    await open(seed);
    await go('view-activities', 'Aktivitäten');
    await page.evaluate(() => setFilter('Tokio'));
    await page.evaluate(() => refreshActivities());
    const left = await page.evaluate(() =>
      acts
        .filter((a) => a.topPlace === 'Tokio')
        .map((a) => a.title)
        .sort(),
    );
    assert.equal(left.includes('Alter Treffer'), false, 'alter automatischer Treffer ist weg');
    assert.ok(
      left.includes('Ichiran Ramen') && left.includes('Senso-ji Tempel'),
      'Favorit und Eingeplantes bleiben',
    );
    assert.equal(
      await page.evaluate(() => acts.some((a) => a.title === 'Fushimi Inari')),
      true,
      'andere Orte unberührt',
    );
    assert.equal(
      await page.evaluate(() => acts.some((a) => a.lat == null && !a.manual)),
      false,
      'keine erfundenen Platzhalter ohne Ort',
    );
    assert.deepEqual(errors, []);
  },
);

t('Übersetzung: ohne Google übernimmt Cloudflare, danach MyMemory', async () => {
  await open();
  // Google bleibt gesperrt (Standard im Test). Cloudflare übersetzt nur "Ichiran Ramen".
  let cfAsked = null;
  await page.route(/\/api\/translate$/, async (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    cfAsked = body;
    r.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        texts: body.texts.map((t) => (t === 'Fushimi Inari' ? 'Fushimi-Inari-Schrein' : null)),
      }),
    });
  });
  await page.route(/api\.mymemory\.translated\.net/, (r) => {
    const q = new URL(r.request().url()).searchParams.get('q');
    r.fulfill({
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        responseStatus: 200,
        responseData: { translatedText: q === 'Senso-ji Tempel' ? 'Sensoji-Tempel' : q },
      }),
    });
  });
  const out = await page.evaluate(() =>
    translateManyToGerman(['Fushimi Inari', 'Senso-ji Tempel']),
  );
  assert.deepEqual(out, ['Fushimi-Inari-Schrein', 'Sensoji-Tempel']);
  assert.ok(
    cfAsked.sources.every((s) => /^[a-z]{2}$/.test(s)),
    'Quellsprache wird mitgeschickt',
  );
  assert.deepEqual(errors, []);
});

t(
  'Sprache: Art der Aktivität bleibt auf Englisch deutsch gespeichert, alte Werte werden geheilt',
  async () => {
    const seed = FIXTURE();
    seed.tp_lang = 'en';
    const acts = JSON.parse(seed.tp_acts);
    acts[0].type = '🏯 Sight';
    acts[1].type = '🏔️ 日帰り旅行';
    seed.tp_acts = JSON.stringify(acts);
    await open(seed);
    const r = await page.evaluate(() => {
      const el = document.getElementById('a-type');
      return {
        stored: acts.slice(0, 2).map((a) => a.type),
        own: normActType('🎡 Eigene Art'),
        options: [...el.options].map((o) => [o.value, o.textContent.trim()]),
      };
    });
    assert.deepEqual(r.stored, ['🏯 Sehenswürdigkeit', '🏔️ Ausflug']);
    assert.equal(r.own, '🎡 Eigene Art');
    assert.ok(r.options.some(([v, t]) => v === '🏯 Sehenswürdigkeit' && t !== v));
    assert.deepEqual(errors, []);
  },
);

t(
  'Sprache: ohne Übersetzung steht auf der Karte Art und Ort statt Deutsch, Eigenes bleibt',
  async () => {
    const seed = FIXTURE();
    seed.tp_lang = 'en';
    const acts = JSON.parse(seed.tp_acts);
    Object.assign(acts[0], { desc: 'Acht Ramen-Läden unter einem Dach.', manual: false });
    Object.assign(acts[1], {
      desc: 'Mein Tipp von Oma.',
      manual: true,
      topPlace: acts[0].topPlace,
    });
    seed.tp_acts = JSON.stringify(acts);
    await open(seed);
    const texts = await page.evaluate(() =>
      acts.slice(0, 2).map((a) => {
        const el = document.createElement('p');
        fillDesc(el, a);
        return el.textContent;
      }),
    );
    assert.equal(
      texts[0],
      `${await page.evaluate(() => typeText(acts[0].type))} · ${acts[0].topPlace}`,
    );
    assert.equal(texts[1], 'Mein Tipp von Oma.');
    await page.evaluate(() => switchView('view-activities', ''));
    await page.waitForSelector('.act-desc');
    assert.ok(!(await page.locator('#activitiesList').innerText()).includes('Acht Ramen'));
    assert.deepEqual(errors, []);
  },
);

t('Sprache: Beschreibungen werden auch ohne Google in die App-Sprache übersetzt', async () => {
  await open({ tp_lang: 'ja' });
  const asked = [];
  await page.route(/\/api\/translate$/, (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    asked.push(body);
    r.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ texts: body.texts.map((_, i) => `美術館です${i}。`) }),
    });
  });
  const out = await page.evaluate(() =>
    Promise.all([
      descToUi('Ein kleines Museum für moderne Kunst am Fluss.'),
      descToUi('Ein großer Park mit altem Baumbestand und Teich.'),
    ]),
  );
  assert.deepEqual(out, ['美術館です0。', '美術館です1。']);
  const mine = asked.filter((b) => b.texts.some((x) => /Museum für moderne|altem Baum/.test(x)));
  assert.equal(mine.length, 1, 'eine gemeinsame Anfrage');
  assert.equal(mine[0].target, 'ja');
  assert.deepEqual(mine[0].sources, ['de', 'de']);
  assert.deepEqual(errors, []);
});

t(
  'Übersetzung: Endlosschleife ("Tokyo-Tokyo-…") wird verworfen, nächste Stufe springt ein',
  async () => {
    await open();
    await page.route(/\/api\/translate$/, (r) =>
      r.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ texts: ['Der Garten von Tokyo-Tokyo-Tokyo-Tokyo-Tokyo-Tokyo-'] }),
      }),
    );
    await page.route(/api\.mymemory\.translated\.net/, (r) =>
      r.fulfill({
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({
          responseStatus: 200,
          responseData: { translatedText: 'Der Ostgarten des Kaiserpalasts.' },
        }),
      }),
    );
    const out = await page.evaluate(() =>
      translateManyToGerman(['皇居東御苑は皇居の東側にある庭園です。']),
    );
    assert.deepEqual(out, ['Der Ostgarten des Kaiserpalasts.']);
    const cleaned = await page.evaluate(() => {
      return (
        typeof badTranslation === 'function' &&
        badTranslation('Seite des Königshauses von Tokyo-Tokyo-Tokyo-Tokyo-Tokyo-') &&
        !badTranslation('Bora Bora ist eine Insel.')
      );
    });
    assert.ok(cleaned);
    assert.deepEqual(errors, []);
  },
);

t('ToDos: hinzufügen, bearbeiten, abhaken, entfernen und im Backup', async () => {
  await open();
  await page.evaluate(() => switchView('view-todos', 'ToDos'));
  assert.equal(await page.locator('#todoAddInput').count(), 0); // kein Eingabefeld mehr oben
  for (const txt of ['JR Pass bestellen', 'Yen abheben']) {
    await page.click('#todoNewBtn');
    await page.fill('#todo-text', txt);
    await page.click('#todoSaveBtn');
  }
  assert.equal(await page.locator('#todoContent .todo-item').count(), 2);
  assert.equal(await page.textContent('#menu-todos-count'), '2');
  // Bearbeiten: Text, Fälligkeit und Notiz
  await page.click('[data-todo-edit] >> text=JR Pass bestellen');
  await page.fill('#todo-text', 'JR Pass online bestellen');
  await page.fill('#todo-due', '2020-01-01');
  await page.fill('#todo-note', 'Mit Reisepassnummer');
  await page.click('#todoSaveBtn');
  const first = page.locator('#todoContent .todo-item').first();
  assert.match(
    await first.textContent(),
    /JR Pass online bestellen[\s\S]*Überfällig[\s\S]*Mit Reisepassnummer/,
  );
  // Abhaken: wandert nach „Erledigt“
  await page.click('input[aria-label="JR Pass online bestellen abhaken"]');
  assert.equal(await page.locator('#todoContent .todo-item').count(), 1);
  assert.match(await page.textContent('#todoDoneToggle'), /Erledigt · 1/);
  assert.equal(await page.textContent('#menu-todos-count'), '1');
  // Entfernen mit Rückgängig
  await page.click('[data-todo-del]');
  assert.equal(await page.locator('#todoContent .todo-item').count(), 0);
  await page.click('#toast .toast-action');
  assert.equal(await page.locator('#todoContent .todo-item').count(), 1);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('tp_todos')));
  assert.equal(stored.items.length, 2);
  assert.ok(
    stored.items.some((x) => x.done && x.due === '2020-01-01' && x.note === 'Mit Reisepassnummer'),
  );
  assert.ok(await page.evaluate(() => EXPORT_KEYS.includes('tp_todos')));
  assert.deepEqual(errors, []);
});

t('Bestätigung: KI ergänzt fehlende Angaben, Prüfdialog erlaubt Korrektur', async () => {
  await open();
  let asked = null;
  await page.route(/\/api\/extract$/, (r) => {
    asked = JSON.parse(r.request().postData());
    r.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          number: 'GK 513',
          dep: '15:25',
          terminal: '3',
          gate: '',
          seat: '',
          from: 'NRT',
          to: 'FUK',
          date: '2026-11-28',
        },
      }),
    });
  });
  const id = await page.evaluate(() => places[1].id);
  // Text, in dem die Regeln nichts finden; E-Mail darf nicht an die KI gehen
  const run = page.evaluate(
    ([id]) =>
      window.bookingRead.applyTransit(
        'leg:' + id,
        'Reiseplan\nAirline: Sonnenflieger\nmax@example.com\nLos geht es um viertel nach drei',
        null,
        false,
      ),
    [id],
  );
  const review = page.locator('#modal-booking-review');
  await review.locator('[data-br="ok"]').waitFor({ timeout: 10000 });
  assert.match(await review.innerText(), /KI[\s\S]*nach Fukuoka \(FUK\) · 28\.11\.2026/);
  assert.equal(await review.locator('#br-train').inputValue(), 'GK 513');
  assert.equal(await review.locator('#br-from').inputValue(), 'Tokyo Narita (NRT)');
  await review.locator('#br-seat').fill('14C');
  await review.locator('[data-br="ok"]').click();
  await run;
  const tr = await page.evaluate(([id]) => places.find((p) => p.id === id).transit, [id]);
  assert.equal(tr.train, 'GK 513');
  assert.equal(tr.dep, '15:25');
  assert.equal(tr.terminal, '3');
  assert.equal(tr.seat, '14C');
  assert.equal(tr.from, 'Tokyo Narita (NRT)');
  assert.equal(asked.kind, 'transit');
  assert.ok(!/example\.com/.test(asked.text));
  // Abbrechen trägt nichts ein; leiser Lauf beim Start überschreibt nichts
  const run2 = page.evaluate(
    ([id]) =>
      window.bookingRead.applyTransit('leg:' + id, 'Flugnummer LH716\nAbflug 10:15', null, false),
    [id],
  );
  await review.locator('[data-br="cancel"]').click({ timeout: 10000 });
  await run2;
  await page.evaluate(
    ([id]) =>
      window.bookingRead.applyTransit('leg:' + id, 'Flugnummer LH716\nAbflug 10:15', null, true),
    [id],
  );
  assert.equal(
    await page.evaluate(([id]) => places.find((p) => p.id === id).transit.train, [id]),
    'GK 513',
  );
  assert.deepEqual(errors, []);
});

t(
  'Texterkennung: Bild wird vorbereitet (Statusleiste weg, dunkel invertiert, vergrößert)',
  async () => {
    await open();
    const r = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 400;
      c.height = 900;
      const g = c.getContext('2d');
      g.fillStyle = '#111';
      g.fillRect(0, 0, 400, 900);
      g.fillStyle = '#eee';
      g.fillRect(50, 400, 300, 40);
      const out = window.bookingRead.prepareForOcr(c);
      const px = out.getContext('2d').getImageData(5, 5, 1, 1).data[0];
      return { w: out.width, h: out.height, bg: px };
    });
    assert.equal(r.w, 1600);
    assert.ok(r.h < 900 * 4 && r.h > 3400, 'Statusleiste abgeschnitten: ' + r.h);
    assert.ok(r.bg > 200, 'dunkler Hintergrund wird hell: ' + r.bg);
    assert.deepEqual(errors, []);
  },
);

t('Station: Navigation zur Unterkunft öffnet Google Maps ab aktuellem Standort', async () => {
  await open();
  await go('view-places', 'Stationen');
  await page.evaluate(() => {
    window.__opened = [];
    window.open = (u) => {
      window.__opened.push(u);
      return null;
    };
  });
  const card = page.locator('#placesList .place-card.station >> nth=0');
  await card.locator('.station-head').click();
  await card.locator('.hotel-nav').click();
  const urls = await page.evaluate(() => {
    const p = places[0],
      out = [window.__opened[0]];
    // ohne Koordinaten: Suche nach Hotelname und Ort
    out.push(hotelNavUrl({ name: 'Kyoto', hotel: 'Royal Park' }));
    return out.concat([p.hotelLat, p.hotelLng]);
  });
  assert.equal(urls[0], `https://www.google.com/maps/dir/?api=1&destination=${urls[2]},${urls[3]}`);
  assert.ok(!/origin=/.test(urls[0]), 'Start = aktueller Standort');
  assert.equal(
    urls[1],
    'https://www.google.com/maps/dir/?api=1&destination=Royal%20Park%2C%20Kyoto',
  );
  assert.deepEqual(errors, []);
});

t(
  'Aktivitäten und Tagesplan: Navigation ab aktuellem Standort, auch ohne Koordinaten',
  async () => {
    await open();
    await page.evaluate(() => {
      window.__opened = [];
      window.open = (u) => {
        window.__opened.push(u);
        return null;
      };
    });
    const r = await page.evaluate(() => {
      const withGeo = { id: 1, title: 'Senso-ji', topPlace: 'Tokio', lat: 35.7148, lng: 139.7967 };
      const noGeo = {
        id: 2,
        title: 'Ichiran Ramen',
        titleDe: 'Ichiran Nudeln',
        topPlace: 'Tokio',
        lat: null,
        lng: null,
      };
      return [actNavUrl(withGeo), actNavUrl(noGeo)];
    });
    assert.equal(r[0], 'https://www.google.com/maps/dir/?api=1&destination=35.7148,139.7967');
    assert.equal(
      r[1],
      'https://www.google.com/maps/dir/?api=1&destination=Ichiran%20Ramen%2C%20Tokio',
    );
    await go('view-activities', 'Aktivitäten');
    const btn = page.locator('#activitiesList .btn-nav-act').first();
    if (await btn.count()) {
      await btn.click();
      const u = await page.evaluate(() => window.__opened.pop());
      assert.match(u, /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=/);
      assert.ok(!/origin=|travelmode=/.test(u));
    }
    assert.deepEqual(errors, []);
  },
);

t('ToDos: Erinnerung weniger als 24 Stunden vor Fälligkeit, nur solange offen', async () => {
  await open();
  const r = await page.evaluate(() => {
    const iso = (d) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const now = new Date(),
      in3d = new Date(Date.now() + 3 * 864e5),
      in2h = new Date(Date.now() + 2 * 3600e3);
    const hm = (d) =>
      `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    localStorage.setItem(
      'tp_todos',
      JSON.stringify({
        v: 1,
        items: [
          { id: 'soon', t: 'Visum prüfen', due: iso(in2h), dueTime: hm(in2h), done: false },
          { id: 'later', t: 'JR Pass', due: iso(in3d), done: false },
          { id: 'nodue', t: 'Ohne Datum', due: '', done: false },
          { id: 'done', t: 'Erledigt', due: iso(in2h), dueTime: hm(in2h), done: true },
          {
            id: 'past',
            t: 'Fähre buchen',
            due: iso(new Date(Date.now() - 3600e3)),
            dueTime: hm(new Date(Date.now() - 3600e3)),
            done: false,
          },
        ],
      }),
    );
    const evs = window.reminders.buildEvents().filter((e) => e.kind === 'todo');
    const t = Date.now();
    const nowEv = evs.find((e) => e.key.startsWith('todonow|soon'));
    return {
      keys: evs.map((e) => e.key.split('|')[1]),
      active: evs.filter((e) => t >= e.notifyFrom && t <= e.notifyTo).map((e) => e.text),
      laterFrom: evs.find((e) => e.key.includes('later'))?.notifyFrom - t,
      nowIn: nowEv && nowEv.notifyFrom - t,
    };
  });
  // mit Uhrzeit zwei Erinnerungen (vorher und zur Fälligkeit), ohne Uhrzeit eine
  assert.deepEqual(r.keys.sort(), ['later', 'past', 'past', 'soon', 'soon']);
  assert.deepEqual(
    r.active.sort(),
    ['ToDo jetzt fällig: Fähre buchen', r.active.find((x) => /Visum/.test(x))].sort(),
  );
  assert.match(
    r.active.find((x) => /Visum/.test(x)),
    /^ToDo fällig (heute|morgen) um \d{2}:\d{2}: Visum prüfen$/,
  );
  assert.ok(
    r.nowIn > 1.9 * 3600e3 && r.nowIn <= 2 * 3600e3,
    'zweite Erinnerung genau zur Fälligkeit',
  );
  assert.ok(r.laterFrom > 24 * 3600e3, 'späteres ToDo erinnert erst später');
  // Banner auf der Startseite, Antippen öffnet die ToDos
  await page.evaluate(() => {
    switchView('view-home', 'Start');
    window.reminders.render();
  });
  assert.equal(
    await page
      .locator('#homeReminder .rem-banner[data-todo]', { hasText: 'jetzt fällig: Fähre buchen' })
      .count(),
    1,
    'überfällig bleibt als Hinweis',
  );
  const banner = page.locator('#homeReminder .rem-banner[data-todo]', { hasText: 'Visum prüfen' });
  assert.match(await banner.innerText(), /Visum prüfen/);
  await banner.locator('.rem-text').click();
  assert.ok(await page.locator('#view-todos.active').count());
  // Abhaken: Erinnerung verschwindet
  await page.click('input[aria-label="Visum prüfen abhaken"]');
  assert.equal(
    await page.evaluate(
      () =>
        window.reminders.buildEvents().filter((e) => e.kind === 'todo' && e.key.includes('soon'))
          .length,
    ),
    0,
  );
  // Dialog: Uhrzeit nur mit Datum, Hinweis auf Erinnerung
  await page.click('[data-todo-edit] >> text=JR Pass');
  assert.equal(await page.locator('#todoRemHint').isVisible(), true);
  await page.fill('#todo-due', '');
  assert.equal(await page.locator('#todo-time').isDisabled(), true);
  assert.equal(await page.locator('#todoRemHint').isVisible(), false);
  assert.deepEqual(errors, []);
});

t('Einstellungen → Benachrichtigungen: Arten einzeln schaltbar, nirgends sonst', async () => {
  await open();
  await page.evaluate(() => {
    const iso = (d) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const d = new Date(Date.now() + 2 * 3600e3);
    localStorage.setItem(
      'tp_todos',
      JSON.stringify({
        v: 1,
        items: [
          {
            id: 'x',
            t: 'Visum',
            due: iso(d),
            dueTime: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
            done: false,
          },
        ],
      }),
    );
  });
  await go('view-settings', 'Einstellungen');
  const box = page.locator('#notifySettings');
  assert.equal(await box.locator('#rem-todo-on').isChecked(), true);
  assert.equal(
    await page.evaluate(() => window.reminders.buildEvents().some((e) => e.kind === 'todo')),
    true,
  );
  await box.locator('#rem-todo-on').uncheck();
  assert.equal(
    await page.evaluate(() => window.reminders.buildEvents().some((e) => e.kind === 'todo')),
    false,
  );
  assert.equal(
    await page.evaluate(() => JSON.parse(localStorage.getItem('tp_reminders')).todoOn),
    false,
  );
  // Vorabend aus: Uhrzeit gesperrt
  await box.locator('#rem-eve-on').uncheck();
  assert.equal(await box.locator('#rem-eve').isVisible(), false);
  assert.equal(
    await page.evaluate(() => window.reminders.buildEvents().some((e) => e.kind === 'eve')),
    false,
  );
  // Check-out-Zeit pro Station
  await box.locator('[data-expand="set-p-checkout"]').click();
  await box.locator('.rem-place input').first().fill('10:30');
  await box.locator('.rem-place input').first().dispatchEvent('change');
  assert.equal(await page.evaluate(() => places[0].checkout), '10:30');
  // ToDo-Dialog verweist nur per Text, ohne eigenen Einstellungs-Knopf; kein Erinnerungs-Dialog mehr
  assert.equal(await page.locator('#todoRemSettings, #modal-reminders').count(), 0);
  assert.deepEqual(errors, []);
});

t('Flug: Abflughafen als eigenes Feld, in der Verbindung sichtbar', async () => {
  await open();
  await go('view-places', 'Stationen');
  const arrival = page.locator('#placesList .transit-leg--end >> nth=0');
  await arrival.locator('summary').click();
  await arrival.locator('.transit-edit').click();
  await page.waitForFunction(() => document.getElementById('modal-transit')?.open);
  assert.equal(await page.locator('label[for="transit-from"]').innerText(), 'Abflughafen');
  await page.fill('#transit-from', 'Frankfurt-Hahn (HHN)');
  await page.click('#transit-save');
  assert.equal(await page.evaluate(() => places[0].transit.from), 'Frankfurt-Hahn (HHN)');
  assert.match(
    await page.locator('#placesList .transit-leg--end >> nth=0').innerText(),
    /Frankfurt-Hahn \(HHN\)/,
  );
  // Reines Kürzel wird lesbar angezeigt
  await page.evaluate(() => {
    places[0].transit.from = 'HND';
    saveData();
  });
  assert.match(
    await page.locator('#placesList .transit-leg--end >> nth=0').innerText(),
    /Tokyo Haneda \(HND\)/,
  );
  // Leiser Lauf beim Start ergänzt nur den fehlenden Flughafen derselben Verbindung
  await page.evaluate(() => {
    places[0].transit = {
      train: 'LH 716',
      dep: '10:15',
      from: '',
      terminal: '',
      gate: '',
      seat: '',
      note: 'x',
    };
  });
  await page.evaluate(() =>
    window.bookingRead.applyTransit(
      'arrival',
      'Flugnummer LH716\nAbflug 11:00\nFrankfurt (FRA) - Tokio (HND)',
      null,
      true,
    ),
  );
  const tr = await page.evaluate(() => places[0].transit);
  assert.equal(tr.from, 'Frankfurt am Main (FRA)');
  assert.equal(tr.dep, '10:15');
  assert.equal(tr.note, 'x');
  assert.deepEqual(errors, []);
});

t(
  'Stationswechsel-Tag: bis Check-out an der Station, dann unterwegs (roter Punkt an der Etappe), nach Ankunft am Ziel',
  async () => {
    const seed = FIXTURE();
    seed.tp_start = day(-4); // Tokio 4 Nächte → heute Wechsel nach Kyoto
    await open(seed);
    await go('view-places', 'Stationen');
    const r = await page.evaluate(() => {
      const d = computedData[0].isoEnd;
      places[1].transit = {
        train: 'Nozomi 215',
        dep: '15:25',
        arr: '17:55',
        from: '',
        terminal: '',
        gate: '',
        seat: '',
        note: '',
      };
      const at = (hhmm) => atTime(d, hhmm);
      const P = (t) => JSON.stringify(tripPosition(at(t)));
      const out = { before: P('10:30'), during: P('12:00'), late: P('17:30'), after: P('18:10') };
      // Eigener Check-out 09:00
      places[0].checkout = '09:00';
      out.earlyCo = P('09:30');
      // Ohne Ankunftszeit: geschätzt aus Abfahrt und Reisedauer (Zug Tokio–Kyoto gut 2 Std.)
      places[1].transit.arr = '';
      out.estDuring = P('17:00');
      out.estAfter = P('19:30');
      // Anzeige während der Fahrt
      places[1].transit.arr = '17:55';
      places[0].checkout = '';
      const realNow = Date.now;
      Date.now = () => at('13:00');
      renderPlaces();
      const leg = document.querySelector('#placesList .transit-leg.is-current');
      out.legText = leg ? leg.textContent : '';
      out.currentStations = document.querySelectorAll(
        '#placesList .place-card.station.is-current',
      ).length;
      out.kyotoStatus =
        document
          .querySelectorAll('#placesList .place-card.station')[1]
          .querySelector('.station-eyebrow, .station-status')?.textContent || '';
      Date.now = realNow;
      return out;
    });
    const core = (j) => {
      const p = JSON.parse(j);
      return { cur: p.cur, leg: p.leg, next: p.next };
    };
    assert.deepEqual(core(r.before), { cur: 0, leg: -1, next: -1 });
    assert.deepEqual(core(r.during), { cur: -1, leg: 0, next: 1 });
    assert.deepEqual(core(r.late), { cur: -1, leg: 0, next: 1 });
    assert.deepEqual(core(r.after), { cur: 1, leg: -1, next: -1 });
    assert.deepEqual(core(r.earlyCo), { cur: -1, leg: 0, next: 1 });
    assert.deepEqual(core(r.estDuring), { cur: -1, leg: 0, next: 1 });
    assert.deepEqual(core(r.estAfter), { cur: 1, leg: -1, next: -1 });
    assert.match(r.legText, /Unterwegs/);
    assert.match(r.legText, /ab 15:25 Uhr · an 17:55 Uhr/);
    assert.equal(r.currentStations, 0);
    assert.match(r.kyotoStatus, /Als Nächstes/i);
    assert.deepEqual(errors, []);
  },
);

t(
  'Anreise und Rückreise: unterwegs zwischen Abflug und Landung, Heimreise ab Check-out',
  async () => {
    const seed = FIXTURE();
    seed.tp_start = day(-4);
    seed.tp_arrival = 'Flug';
    seed.tp_return = 'Flug';
    seed.tp_return_booking = JSON.stringify({
      train: 'JL 407',
      dep: '10:40',
      arr: '20:30',
      from: 'KIX',
      terminal: '',
      gate: '',
      seat: '',
      note: '',
    });
    await open(seed);
    await go('view-places', 'Stationen');
    const r = await page.evaluate(() => {
      const iso0 = computedData[0].isoStart,
        isoL = computedData[places.length - 1].isoEnd;
      places[0].transit = {
        train: 'JL 408',
        dep: '20:05',
        arr: '06:30',
        from: '',
        terminal: '3',
        gate: '',
        seat: '',
        note: '',
      };
      const P = (d, hm) => JSON.stringify(tripPosition(atTime(d, hm)));
      const out = {
        arrBefore: P(iso0, '18:00'),
        arrDuring: P(iso0, '21:00'),
        arrNightAfter: P(localISO(new Date(atTime(iso0, '05:00') + 864e5)), '05:00'),
        arrAfter: P(localISO(new Date(atTime(iso0, '05:00') + 864e5)), '07:00'),
        retBefore: P(isoL, '07:00'),
        retDuring: P(isoL, '12:30'),
        retAfter: P(isoL, '21:00'),
      };
      // Anzeige: Anreise als laufend markiert
      const realNow = Date.now;
      Date.now = () => atTime(iso0, '21:00');
      renderPlaces();
      out.arrEl = !!document.querySelector('#placesList .transit-leg--end.is-current');
      out.arrText =
        document.querySelector('#placesList .transit-leg--end.is-current')?.textContent || '';
      Date.now = realNow;
      return out;
    });
    assert.equal(JSON.parse(r.arrBefore).inArr, false);
    assert.equal(JSON.parse(r.arrDuring).inArr, true);
    assert.equal(JSON.parse(r.arrAfter).inArr, false);
    assert.equal(JSON.parse(r.arrNightAfter).inArr, true, 'Nachtflug: vor der Landung am Folgetag');
    assert.equal(JSON.parse(r.retDuring).inRet, true);
    assert.equal(JSON.parse(r.retBefore).inRet, false);
    assert.equal(JSON.parse(r.retAfter).inRet, false);
    assert.equal(r.arrEl, true);
    assert.match(r.arrText, /Unterwegs/);
    assert.deepEqual(errors, []);
  },
);

t('Tagesplan: Route planen auch mit eigenen Einträgen ohne Koordinaten', async () => {
  const seed = FIXTURE();
  seed.tp_plan = JSON.stringify([
    { id: 501, day: day(3), city: 'Tokio', text: 'Tokyo Tower', dayOrder: 2, done: false },
    { id: 502, day: day(3), city: 'Tokio', text: 'teamLab Planets', dayOrder: 3, done: false },
  ]);
  await open(seed);
  await page.evaluate(() => {
    window.__opened = [];
    window.open = (u) => {
      window.__opened.push(u);
      return null;
    };
  });
  await go('view-dayplan', 'Tagesplan');
  await pickDay(day(3));
  const card = dayCard(day(3));
  assert.match(await card.locator('h3').innerText(), /3 Punkte/); // Senso-ji (Favorit) + 2 eigene
  const btn = card.locator('.dp-route');
  assert.equal(await btn.innerText(), 'Route');
  await btn.click();
  const url = decodeURIComponent(await page.evaluate(() => window.__opened.pop()));
  // Start an der Unterkunft, Reihenfolge des Tagesplans, eigene Einträge über Name und Ort,
  // zum Schluss zurück zur Unterkunft
  assert.match(url, /origin=35\.6955,139\.7006/);
  assert.match(url, /waypoints=35\.7148,139\.7967\|Tokyo Tower, Tokio\|teamLab Planets, Tokio$/);
  assert.match(url, /destination=35\.6955,139\.7006&/);
  // Nur eigene Einträge, keine Koordinaten: Knopf trotzdem aktiv
  await page.evaluate(() => {
    acts.forEach((a) => {
      a.favorite = false;
    });
    saveData();
    renderDayPlan();
  });
  assert.match(await card.locator('h3').innerText(), /2 Punkte/);
  await card.locator('.dp-route').click(); // nur eigene Einträge ohne Koordinaten: Route geht trotzdem
  assert.match(
    decodeURIComponent(await page.evaluate(() => window.__opened.pop())),
    /waypoints=Tokyo Tower, Tokio\|teamLab Planets, Tokio$/,
  );
  assert.deepEqual(errors, []);
});

t('Tagesplan: Punkt direkt an einem Tag hinzufügen (Tag und Ort vorbelegt)', async () => {
  const seed = FIXTURE();
  seed.tp_plan = JSON.stringify([
    { id: 501, day: day(3), city: 'Tokio', text: 'Tokyo Tower', dayOrder: 2, done: false },
  ]);
  await open(seed);
  await go('view-dayplan', 'Tagesplan');
  await pickDay(day(3));
  const card = dayCard(day(3));
  await page.click('#view-dayplan .fab-add-act'); // Plus-Knopf: legt am gewählten Tag an
  await page.waitForFunction(() => document.getElementById('modal-plan').open);
  assert.equal(
    await page.locator('#pl-day').inputValue(),
    await page.evaluate(
      (d) => d,
      (() => {
        const x = new Date();
        x.setDate(x.getDate() + 3);
        return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
      })(),
    ),
  );
  assert.equal(await page.locator('#pl-city').inputValue(), 'Tokio');
  await page.fill('#pl-text', 'Shibuya Crossing');
  await page.click('#modal-plan .btn:not(.btn-secondary)');
  assert.match(await card.innerText(), /Shibuya Crossing/);
  // Keine vorgefertigten Punkte: Wechseltage ohne eigene Einträge erscheinen nicht, keine „Weiter nach …“-Blöcke
  assert.equal(
    await page.locator('#dayPlanList .transit-day, #dayPlanList .transit-day-card').count(),
    0,
  );
  assert.doesNotMatch(await page.locator('#dayPlanList').innerText(), /Weiter nach/);
  assert.deepEqual(errors, []);
});

t(
  'Tagesplan Wechseltag: Route von alter zu neuer Unterkunft, Punkte als Zwischenstopps',
  async () => {
    const seed = FIXTURE(); // Tokio ab day(2), 4 Nächte → Wechsel nach Kyoto an day(6)
    seed.tp_plan = JSON.stringify([
      { id: 601, day: day(6), city: 'Kyoto', text: 'Nagoya Castle', dayOrder: 0, done: false },
      { id: 602, day: day(6), city: 'Kyoto', text: 'Fushimi Inari', dayOrder: 1, done: false },
    ]);
    await open(seed);
    await page.evaluate(() => {
      window.__opened = [];
      window.open = (u) => {
        window.__opened.push(u);
        return null;
      };
    });
    await go('view-dayplan', 'Tagesplan');
    await pickDay(day(6));
    const card = dayCard(day(6));
    assert.match(await card.locator('.dayplan-count').first().innerText(), /Stationswechsel/);
    const btn = card.locator('.dp-route');
    assert.equal(await btn.innerText(), 'Route Tokio → Kyoto');
    await btn.click();
    const url = decodeURIComponent(await page.evaluate(() => window.__opened.pop()));
    assert.match(url, /origin=35\.6955,139\.7006/); // Hotel Tokio
    assert.match(url, /destination=35\.0094,135\.76/); // Hotel Kyoto
    assert.match(url, /waypoints=Nagoya Castle, Kyoto\|Fushimi Inari, Kyoto/);
    assert.match(url, /travelmode=transit/);
    assert.equal(
      await page.locator('.transit-day-card', { hasText: 'Weiter nach Kyoto' }).count(),
      0,
      'keine zweite Wechselkarte',
    );
    assert.deepEqual(errors, []);
  },
);

t(
  'Tagesplan: Reihenfolge automatisch optimiert (Wechseltag, eigene Punkte werden im Hintergrund verortet)',
  async () => {
    const seed = FIXTURE(); // Wechsel Tokio → Kyoto an day(6)
    seed.tp_plan = JSON.stringify([
      { id: 701, day: day(6), city: 'Kyoto', text: 'Kiyomizu-dera', dayOrder: 0, done: false },
      { id: 702, day: day(6), city: 'Kyoto', text: 'Tokyo Skytree', dayOrder: 1, done: false },
      { id: 703, day: day(6), city: 'Kyoto', text: 'Nagoya Castle', dayOrder: 2, done: false },
      { id: 704, day: day(6), city: 'Kyoto', text: 'Unbekannter Ort', dayOrder: 3, done: false },
    ]);
    await open(seed);
    const asked = [];
    const geo = {
      'Kiyomizu-dera': [34.9949, 135.785],
      'Tokyo Skytree': [35.7101, 139.8107],
      'Nagoya Castle': [35.1856, 136.8992],
    };
    await page.route(/nominatim\.openstreetmap\.org\/search/, (r) => {
      const q = new URL(r.request().url()).searchParams.get('q');
      if (!r.request().url().includes('namedetails=')) asked.push(q); // ohne die Bildsuche
      const hit = Object.entries(geo).find(([k]) => q.startsWith(k));
      r.fulfill({
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(hit ? [{ lat: String(hit[1][0]), lon: String(hit[1][1]) }] : []),
      });
    });
    await go('view-dayplan', 'Tagesplan');
    await pickDay(day(6));
    const day6 = day(6);
    assert.equal(
      await page.locator('.dayplan-optimize').count(),
      0,
      'kein Knopf „Reihenfolge optimieren“ mehr',
    );
    // Tokio → Skytree → Nagoya → Kiyomizu → Kyoto; der Punkt ohne Standort bleibt auf Platz 4
    await page.waitForFunction(
      (d) =>
        [
          ...document.querySelectorAll(
            `#dayPlanList .dayplan-card[data-day="${d}"] .dayplan-item-title`,
          ),
        ]
          .map((e) => e.textContent)
          .join('|') === 'Tokyo Skytree|Nagoya Castle|Kiyomizu-dera|Unbekannter Ort',
      day6,
      { timeout: 20000 },
    );
    assert.equal(asked.length, 4);
    assert.ok(asked[0].includes('Kyoto') && asked[0].includes('Japan'));
    // Standorte bleiben gespeichert
    assert.equal(await page.evaluate(() => planPoints.find((p) => p.id === 702).lat), 35.7101);
    // Exakt vs. Näherung: bei 10 Punkten liefert das Verfahren eine gültige Reihenfolge, nicht länger als die Eingabe
    const ok = await page.evaluate(() => {
      const pts = Array.from({ length: 10 }, (_, i) => ({
        lat: 35 + Math.sin(i * 7) * 0.3,
        lng: 135.7 + Math.cos(i * 3) * 0.3,
      }));
      const s = { lat: 35, lng: 135.7 };
      const ord = shortestOrder(s, s, pts);
      const len = (o) => {
        let c = distanceKm(s.lat, s.lng, pts[o[0]].lat, pts[o[0]].lng);
        for (let k = 1; k < o.length; k++)
          c += distanceKm(pts[o[k - 1]].lat, pts[o[k - 1]].lng, pts[o[k]].lat, pts[o[k]].lng);
        return c + distanceKm(pts[o[o.length - 1]].lat, pts[o[o.length - 1]].lng, s.lat, s.lng);
      };
      return (
        [...ord].sort((a, b) => a - b).join() === pts.map((_, i) => i).join() &&
        len(ord) <= len(pts.map((_, i) => i)) + 1e-9
      );
    });
    assert.ok(ok);
    assert.deepEqual(errors, []);
  },
);

t(
  'Tagesplan: normaler Tag optimiert als offener Weg (nah zuerst), Route mit allen Stopps zu Fuß',
  async () => {
    const seed = FIXTURE(); // Hotel Tokio 35.6955,139.7006
    const P = (id, text, lat, lng, o) => ({
      id,
      day: day(3),
      city: 'Tokio',
      text,
      lat,
      lng,
      dayOrder: o,
      done: false,
    });
    // Weit weg zuerst eingetragen, nah zuletzt
    seed.tp_plan = JSON.stringify([
      P(801, 'Fern 3', 35.6955, 139.8, 0),
      P(802, 'Fern 2', 35.6955, 139.78, 1),
      P(803, 'Mitte', 35.6955, 139.76, 2),
      P(804, 'Nah 2', 35.6955, 139.74, 3),
      P(805, 'Nah 1', 35.6955, 139.72, 4),
    ]);
    await open(seed);
    await page.evaluate(() => {
      acts.forEach((a) => {
        a.favorite = false;
      });
      saveData();
      window.__opened = [];
      window.open = (u) => {
        window.__opened.push(u);
        return null;
      };
    });
    await go('view-dayplan', 'Tagesplan');
    await pickDay(day(3));
    const card = () => dayCard(day(3));
    // Ohne Knopf: schon beim Öffnen nach dem kürzesten Weg sortiert
    assert.deepEqual(await card().locator('.dayplan-item-title').allInnerTexts(), [
      'Nah 1',
      'Nah 2',
      'Mitte',
      'Fern 2',
      'Fern 3',
    ]);
    await card().locator('.dp-route').click();
    const url = decodeURIComponent(await page.evaluate(() => window.__opened.pop()));
    assert.match(
      url,
      /waypoints=35\.6955,139\.72\|35\.6955,139\.74\|35\.6955,139\.76\|35\.6955,139\.78\|35\.6955,139\.8$/,
    );
    assert.match(url, /destination=35\.6955,139\.7006&/); // zum Schluss zurück zur Unterkunft
    assert.match(url, /travelmode=walking/);
    // Mit dem Mietwagen angereist (Kyoto → Osaka): Tagesroute in Osaka mit dem Auto, Ende an der Unterkunft
    await page.evaluate(() => {
      const o = places.find((p) => clean(p.name) === 'Osaka');
      planDayRoute(
        'Osaka',
        [
          { text: 'A', lat: o.lat + 0.01, lng: o.lng },
          { text: 'B', lat: o.lat + 0.02, lng: o.lng },
        ],
        true,
        '2099-01-01',
      );
    });
    const osakaUrl = decodeURIComponent(await page.evaluate(() => window.__opened.pop()));
    assert.match(osakaUrl, /travelmode=driving/);
    assert.match(osakaUrl, /waypoints=[^&]+\|[^&]+$/);
    assert.deepEqual(errors, []);
  },
);

t(
  'Tagesplan: Reihenfolge nach echter Fahrstrecke (OSRM), gemerkt; ohne Antwort Luftlinie',
  async () => {
    const seed = FIXTURE(); // Hotel Tokio 35.6955,139.7006
    const P = (id, text, lng, o) => ({
      id,
      day: day(3),
      city: 'Tokio',
      text,
      lat: 35.6955,
      lng,
      dayOrder: o,
      done: false,
    });
    seed.tp_plan = JSON.stringify([
      P(1101, 'Nah', 139.75, 0),
      P(1102, 'Mitte', 139.8, 1),
      P(1103, 'Fern', 139.85, 2),
    ]);
    await open(seed);
    await page.evaluate(() => {
      acts.forEach((a) => {
        a.favorite = false;
      });
      saveData();
    });
    // „Nah“ liegt in Luftlinie nah, ist per Straße aber nur von „Fern“ aus kurz erreichbar (wie Nyuto Onsen)
    let asked = 0,
      release;
    const gate = new Promise((r) => {
      release = r;
    });
    await page.route(/router\.project-osrm\.org\/table/, async (r) => {
      asked++;
      await gate;
      const pts = new URL(r.request().url()).pathname
        .split('/')
        .pop()
        .split(';')
        .map((c) => c.split(',').map(Number));
      const km = (a, b) => Math.hypot((a[0] - b[0]) * 90.6, (a[1] - b[1]) * 111) * 1000;
      const nah = (p) => Math.abs(p[0] - 139.75) < 0.001,
        fern = (p) => Math.abs(p[0] - 139.85) < 0.001;
      const distances = pts.map((a) =>
        pts.map((b) =>
          a === b ? 0 : (nah(a) || nah(b)) && !(fern(a) || fern(b)) ? 50000 : km(a, b),
        ),
      );
      r.fulfill({
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ code: 'Ok', distances }),
      });
    });
    await go('view-dayplan', 'Tagesplan');
    await pickDay(day(3));
    const card = () => dayCard(day(3));
    // Bis die Antwort da ist: Luftlinie
    assert.deepEqual(await card().locator('.dayplan-item-title').allInnerTexts(), [
      'Nah',
      'Mitte',
      'Fern',
    ]);
    release();
    await page.waitForFunction(
      (d) =>
        [
          ...document.querySelectorAll(
            `#dayPlanList .dayplan-card[data-day="${d}"] .dayplan-item-title`,
          ),
        ]
          .map((e) => e.textContent)
          .join('|') === 'Mitte|Fern|Nah',
      day(3),
    );
    assert.equal(asked, 1);
    // Gemerkt (auch über einen Neustart) und unabhängig von der Reihenfolge der Punkte
    await page.evaluate(() => renderDayPlan());
    assert.equal(asked, 1);
    assert.ok(
      await page.evaluate(
        () => Object.keys(JSON.parse(localStorage.getItem('tp_road_tables'))).length === 1,
      ),
    );
    // Nahe Punkte (zu Fuß in der Stadt) fragen keinen Routendienst
    assert.equal(
      await page.evaluate(() =>
        roadTableWanted([
          { lat: 35.69, lng: 139.7 },
          { lat: 35.69, lng: 139.71 },
          { lat: 35.7, lng: 139.7 },
        ]),
      ),
      false,
    );
    assert.deepEqual(errors, []);
  },
);

t(
  'Tagesplan: nah zuerst, außer die Reihenfolge wurde von Hand gesetzt – ein neuer Punkt sortiert wieder automatisch',
  async () => {
    const seed = FIXTURE();
    const P = (id, text, lat, lng, o) => ({
      id,
      day: day(3),
      city: 'Tokio',
      text,
      lat,
      lng,
      dayOrder: o,
      done: false,
    });
    seed.tp_plan = JSON.stringify([
      P(901, 'Fern', 35.6955, 139.8, 0),
      P(902, 'Mitte', 35.6955, 139.76, 1),
      P(903, 'Nah', 35.6955, 139.72, 2),
    ]);
    await open(seed);
    await page.evaluate(() => {
      acts.forEach((a) => {
        a.favorite = false;
      });
      saveData();
      window.__opened = [];
      window.open = (u) => {
        window.__opened.push(u);
        return null;
      };
    });
    await go('view-dayplan', 'Tagesplan');
    await pickDay(day(3));
    const card = () => dayCard(day(3));
    await card().locator('.dp-route').click();
    let url = decodeURIComponent(await page.evaluate(() => window.__opened.pop()));
    assert.match(url, /waypoints=35\.6955,139\.72\|35\.6955,139\.76\|35\.6955,139\.8$/);
    assert.match(url, /destination=35\.6955,139\.7006&/);
    assert.deepEqual(await card().locator('.dayplan-item-title').allInnerTexts(), [
      'Nah',
      'Mitte',
      'Fern',
    ]);
    // Von Hand verschoben: Reihenfolge bleibt so
    await page.evaluate(() => moveDayEntry('pt', 903, 1));
    assert.deepEqual(await card().locator('.dayplan-item-title').allInnerTexts(), [
      'Mitte',
      'Nah',
      'Fern',
    ]);
    await card().locator('.dp-route').click();
    url = decodeURIComponent(await page.evaluate(() => window.__opened.pop()));
    assert.match(url, /waypoints=35\.6955,139\.76\|35\.6955,139\.72\|35\.6955,139\.8$/);
    await page.evaluate(() => renderDayPlan());
    assert.deepEqual(
      await card().locator('.dayplan-item-title').allInnerTexts(),
      ['Mitte', 'Nah', 'Fern'],
      'Handsortierung bleibt beim Neuzeichnen',
    );
    // Knopf „Optimierte Reihenfolge“ holt die kürzeste Route zurück
    await card().locator('.dp-reopt').click();
    assert.deepEqual(
      await card().locator('.dayplan-item-title').allInnerTexts(),
      ['Nah', 'Mitte', 'Fern'],
      'optimierte Reihenfolge nach Knopf',
    );
    assert.equal(await card().locator('.dp-reopt').count(), 0);
    // Neuer Punkt am Tag: wieder automatisch (der Punkt ohne Standort kommt ans Ende)
    // Playwright scrollt vor dem Klick auf „Route“ evtl. nach unten, dann ist der Plus-Knopf ausgeblendet
    await page.locator('#dayPlanList').evaluate((e) => (e.scrollTop = 0));
    await page.waitForFunction(() => !document.querySelector('#view-dayplan.fab-away'));
    await page.click('#view-dayplan .fab-add-act');
    await page.fill('#pl-text', 'Neu');
    await page.click('#modal-plan .btn:not(.btn-secondary)');
    assert.deepEqual(await card().locator('.dayplan-item-title').allInnerTexts(), [
      'Nah',
      'Mitte',
      'Fern',
      'Neu',
    ]);
    assert.deepEqual(errors, []);
  },
);

t(
  'Tagesplan-Route: Unterkunft ohne Koordinaten wird nachverortet; heute vor Ort startet die Route am eigenen Standort',
  async () => {
    const seed = FIXTURE();
    const pl = JSON.parse(seed.tp_places);
    pl[0].hotelLat = null;
    pl[0].hotelLng = null;
    seed.tp_places = JSON.stringify(pl);
    const P = (id, text, lng, o) => ({
      id,
      day: day(3),
      city: 'Tokio',
      text,
      lat: 35.6955,
      lng,
      dayOrder: o,
      done: false,
    });
    seed.tp_plan = JSON.stringify([
      P(951, 'West 1', 139.66, 0),
      P(952, 'West 2', 139.7, 1),
      P(953, 'Ost', 139.78, 2),
    ]);
    await open(seed);
    await page.route(/nominatim\.openstreetmap\.org\/search/, (r) => {
      const q = new URL(r.request().url()).searchParams.get('q');
      r.fulfill({
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(/Gracery/.test(q) ? [{ lat: '35.6955', lon: '139.80' }] : []),
      });
    });
    await page.evaluate(() => {
      acts.forEach((a) => {
        a.favorite = false;
      });
      saveData();
      window.__opened = [];
      window.open = (u) => {
        window.__opened.push(u);
        return null;
      };
    });
    await go('view-dayplan', 'Tagesplan');
    await page.waitForFunction(() => places[0].hotelLat === 35.6955, null, { timeout: 10000 });
    await pickDay(day(3));
    const card = () => dayCard(day(3));
    await card().locator('.dp-route').click();
    let url = decodeURIComponent(await page.evaluate(() => window.__opened.pop()));
    // Ab dem Hotel im Osten: erst Ost, dann West 2, zuletzt West 1 (nicht ab der Stationsmitte im Westen)
    assert.match(url, /origin=35\.6955,139\.8&/);
    assert.match(url, /waypoints=35\.6955,139\.78\|35\.6955,139\.7\|35\.6955,139\.66$/);
    assert.match(url, /destination=35\.6955,139\.8&/); // zurück zum Hotel
    // Heute und in der Stadt: Start am eigenen Standort (Maps nimmt „Mein Standort“, kein origin)
    await page.evaluate(
      (d) => {
        window.todayISO = () => d;
        userLocation = { lat: 35.6955, lng: 139.65 };
      },
      await page.evaluate(() => planPoints[0].day),
    );
    await card().locator('.dp-route').click();
    url = decodeURIComponent(await page.evaluate(() => window.__opened.pop()));
    assert.doesNotMatch(url, /origin=/);
    assert.match(url, /waypoints=35\.6955,139\.66\|35\.6955,139\.7\|35\.6955,139\.78$/);
    assert.match(url, /destination=35\.6955,139\.8&/); // ab „Mein Standort“, zum Schluss zum Hotel
    assert.deepEqual(errors, []);
  },
);

t(
  'Tagesplan: heute startet der Tag immer am eigenen Standort – auch am Wechseltag und weit weg von der Station',
  async () => {
    const seed = FIXTURE(); // Wechsel Tokio → Kyoto an day(6)
    const P = (id, text, lat, lng, o) => ({
      id,
      day: day(6),
      city: 'Kyoto',
      text,
      lat,
      lng,
      dayOrder: o,
      done: false,
    });
    seed.tp_plan = JSON.stringify([
      P(1201, 'Hamamatsu', 34.71, 137.73, 0),
      P(1202, 'Gifu', 35.42, 136.76, 1),
    ]);
    await open(seed);
    await page.evaluate(() => {
      acts.forEach((a) => {
        a.favorite = false;
      });
      saveData();
      window.__opened = [];
      window.open = (u) => {
        window.__opened.push(u);
        return null;
      };
    });
    await go('view-dayplan', 'Tagesplan');
    await pickDay(day(6));
    const card = () => dayCard(day(6));
    // Nicht heute: Start an der Unterkunft in Tokio
    await card().locator('.dp-route').click();
    let url = decodeURIComponent(await page.evaluate(() => window.__opened.pop()));
    assert.match(url, /origin=35\.6955,139\.7006&/);
    // Heute, Standort in Nagoya (über 250 km von Tokio): Start dort – auch ohne Standort lässt Maps den Start weg
    await page.evaluate((d) => {
      window.todayISO = () => d;
      userLocation = null;
    }, day(6));
    await card().locator('.dp-route').click();
    url = decodeURIComponent(await page.evaluate(() => window.__opened.pop()));
    assert.doesNotMatch(url, /origin=/);
    await page.evaluate(() => {
      userLocation = { lat: 35.18, lng: 136.9 };
    });
    assert.deepEqual(
      await page.evaluate((d) => {
        const e = dayRouteEnds(d, dayEntries(d));
        return [e.start.lat, e.start.here];
      }, day(6)),
      [35.18, true],
    );
    await card().locator('.dp-route').click();
    url = decodeURIComponent(await page.evaluate(() => window.__opened.pop()));
    assert.doesNotMatch(url, /origin=/);
    assert.match(url, /destination=/);
    assert.deepEqual(errors, []);
  },
);

t('Aktivitäten: Standort an einer Station wählt diese, sonst „Mein Standort“', async () => {
  await open({ ...FIXTURE(), tp_start: day(-5) }); // Tokio 4 Nächte vorbei → jetzt in Kyoto
  const setGeo = (lat, lng) =>
    page.evaluate(
      ([la, ln]) => {
        userLocation = null;
        Object.defineProperty(navigator, 'geolocation', {
          configurable: true,
          value: {
            getCurrentPosition: (ok) =>
              setTimeout(() => ok({ coords: { latitude: la, longitude: ln } }), 20),
          },
        });
      },
      [lat, lng],
    );
  const active = () => page.locator('#activityFilters .chip.active').innerText();
  await setGeo(35.66, 139.7); // in Tokio
  await go('view-activities', 'Aktivitäten');
  const chips = (
    await page.locator('#activityFilters .chip:not(.chip-search)').allInnerTexts()
  ).map((x) => x.replace(/\s+\d+$/, '').trim());
  assert.deepEqual(chips, ['Mein Standort', 'Kyoto', 'Osaka', 'Tokio']); // aktuelle, folgende, dann die besuchten
  await page.waitForFunction(() =>
    /Tokio/.test(document.querySelector('#activityFilters .chip.active')?.innerText || ''),
  );
  // Standort fernab jeder Station → „Mein Standort“
  await go('view-home', 'Start');
  await setGeo(43.06, 141.35); // Sapporo
  await go('view-activities', 'Aktivitäten');
  await page.waitForFunction(() =>
    /Mein Standort/.test(document.querySelector('#activityFilters .chip.active')?.innerText || ''),
  );
  // Eigene Auswahl bleibt, solange man in der Ansicht ist
  await page.locator('#activityFilters .chip', { hasText: 'Osaka' }).first().click();
  assert.match(await active(), /Osaka/);
  assert.deepEqual(errors, []);
});

t('Karte: Standort-Knopf springt erst zum Standort, weiterer Tipp zoomt heran', async () => {
  await open();
  await go('view-map', 'Reiseroute Karte');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (ok) =>
          setTimeout(() => ok({ coords: { latitude: 35.6595, longitude: 139.7005 } }), 20),
      },
    });
    map.setView([35.0, 136.0], 6, { animate: false });
  });
  const state = () => page.evaluate(() => ({ z: map.getZoom(), c: map.getCenter() }));
  await page.click('#locateBtn');
  await page.waitForFunction(
    () => map.getZoom() >= 15 && Math.abs(map.getCenter().lat - 35.6595) < 0.002,
    null,
    { timeout: 5000 },
  );
  const s1 = await state();
  assert.equal(s1.z, 15);
  await page.waitForTimeout(800);
  await page.click('#locateBtn');
  await page.waitForFunction((z) => map.getZoom() > z, s1.z, { timeout: 5000 });
  assert.equal((await state()).z, 17);
  assert.ok(Math.abs((await state()).c.lng - 139.7005) < 0.002);
  assert.deepEqual(errors, []);
});

t(
  'Tagesplan: abgehakte Punkte zählen nicht als Stopp und fehlen in der Google-Maps-Route',
  async () => {
    const seed = FIXTURE();
    const P = (id, text, lng, o, done) => ({
      id,
      day: day(3),
      city: 'Tokio',
      text,
      lat: 35.6955,
      lng,
      dayOrder: o,
      done,
    });
    seed.tp_plan = JSON.stringify([
      P(971, 'Offen A', 139.72, 0, false),
      P(972, 'Erledigt', 139.74, 1, true),
      P(973, 'Offen B', 139.76, 2, false),
    ]);
    await open(seed);
    await page.evaluate(() => {
      acts.forEach((a) => {
        a.favorite = false;
      });
      saveData();
      window.__opened = [];
      window.open = (u) => {
        window.__opened.push(u);
        return null;
      };
    });
    await go('view-dayplan', 'Tagesplan');
    await pickDay(day(3));
    const card = dayCard(day(3));
    assert.match(await card.locator('h3').innerText(), /3 Punkte/); // abgehakte zählen als Punkt, nicht als Stopp
    const btn = card.locator('.dp-route');
    await btn.click();
    const url = decodeURIComponent(await page.evaluate(() => window.__opened.pop()));
    assert.doesNotMatch(url, /139\.74/);
    assert.match(url, /waypoints=35\.6955,139\.72\|35\.6955,139\.76$/);
    assert.match(url, /destination=35\.6955,139\.7006&/);
    assert.deepEqual(errors, []);
  },
);

t('Installations-Banner: ausgeblendet nicht per Tab erreichbar, eingeblendet schon', async () => {
  await open();
  assert.equal(await page.evaluate(() => document.getElementById('install-banner').inert), true);
  await page.evaluate(() => setInstallBanner(true));
  assert.equal(await page.evaluate(() => document.getElementById('install-banner').inert), false);
  await page.click('#btn-dismiss');
  assert.equal(await page.evaluate(() => document.getElementById('install-banner').inert), true);
  assert.deepEqual(errors, []);
});

t('Logs-Tab: zeigt mitgeschnittene Meldungen, Leeren-Knopf leert den Puffer', async () => {
  await open();
  await page.evaluate(() => console.warn('Testmeldung für den Logs-Tab'));
  await go('view-logs', 'Logs');
  assert.match(await page.locator('#logsOutput').innerText(), /WARN Testmeldung für den Logs-Tab/);
  await page.click('#view-logs [data-click="clearLogsView()"]');
  assert.equal(await page.evaluate(() => getLogs().length), 0);
  assert.match(await page.locator('#logsOutput').innerText(), /noch keine Logs/);
  assert.deepEqual(errors, []);
});

t('Design-Umschalter: Leiste mit Symbol und Wort, Auswahl markiert', async () => {
  await open();
  await go('view-settings', 'Einstellungen');
  const btns = page.locator('#themeSwitcher .theme-btn');
  assert.deepEqual(
    (await btns.allInnerTexts()).map((t) => t.trim()),
    ['Hell', 'Dunkel', 'Auto'],
  );
  await page.click('#themeSwitcher [data-theme="dark"]');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  assert.equal(
    await page.getAttribute('#themeSwitcher [data-theme="dark"]', 'aria-pressed'),
    'true',
  );
  await page.waitForTimeout(400);
  // Auswahl hebt sich von den anderen ab – neutral, Rot bleibt SOS und Hauptaktion vorbehalten
  const bg = (sel) =>
    page
      .locator(`#themeSwitcher [data-theme="${sel}"]`)
      .evaluate((b) => getComputedStyle(b).backgroundColor);
  assert.notEqual(await bg('dark'), await bg('light'));
  assert.notEqual(await bg('dark'), 'rgb(255, 77, 94)');
  assert.deepEqual(errors, []);
});

t(
  'Mietwagen-Bestätigung: Prüfdialog mit Mietwagen-Feldern, Notiz zur Rückgabe, Anzeige ohne „Sitz“',
  async () => {
    await open();
    await go('view-places', 'Stationen');
    const id = await page.evaluate(() => {
      places[2].transit = null;
      places[2].transport = '';
      saveData();
      return places[2].id;
    });
    const mail =
      'Reservierungsnummer: W8350993\nAbholort: Mietstandort Hakata Eki Chikushi-guchi\nRückgabeort: Miyazaki Tachibana-dori\nFahrzeugklasse: EA CLASS Ökoauto (Elektro)\nMietzeitraum: Montag, 30. November 2026, 9:30 Uhr - Freitag, 4. Dezember 2026, 19:00 Uhr';
    const run = page.evaluate(
      ([id, mail]) => window.bookingRead.applyTransit('leg:' + id, mail, null, false),
      [id, mail],
    );
    const review = page.locator('#modal-booking-review');
    await review.locator('[data-br="ok"]').waitFor({ timeout: 10000 });
    assert.match(await review.locator('h3').innerText(), /Mietwagen übernehmen/);
    assert.equal(await page.locator('label[for="br-from"]').innerText(), 'Abholort');
    assert.equal(await review.locator('#br-dep').inputValue(), '09:30');
    await review.locator('[data-br="ok"]').click();
    await run;
    const r = await page.evaluate((id) => {
      const p = places.find((x) => x.id === id);
      return { t: p.transit, mode: p.transport };
    }, id);
    assert.equal(r.t.train, 'EA CLASS Ökoauto');
    assert.equal(r.t.from, 'Mietstandort Hakata Eki Chikushi-guchi');
    assert.equal(r.t.seat, 'Nr. W8350993');
    assert.match(r.t.note, /^Rückgabe: Miyazaki Tachibana-dori, Freitag/);
    assert.equal(r.mode, 'Mietwagen');
    const leg = page.locator('#placesList .transit-leg', { hasText: 'Weiter nach Osaka' });
    // Eingeklappt: erst Verkehrsmittel, Entfernung und Dauer, dann kurz Fahrzeug und Abholzeit
    assert.match(
      await leg.locator(':scope > summary').innerText(),
      /Mietwagen · ca\. \d+ km · ca\. [^·]+ · EA CLASS Ökoauto · ab 09:30/,
    );
    await leg.locator(':scope > summary').click();
    const legText = await leg.innerText();
    assert.match(legText, /ab 09:30 Uhr · Nr\. W8350993/);
    assert.doesNotMatch(legText, /Sitz Nr\./);
    assert.deepEqual(errors, []);
  },
);

t(
  'Bild-KI: nur wenn eingeschaltet, springt ein wenn Text nichts findet, Herkunft im Prüfdialog',
  async () => {
    await open();
    await go('view-settings', 'Einstellungen');
    await page.evaluate(() => {
      document.getElementById('set-advanced').open = true;
    });
    const cb = page.locator('#vision-ai-on');
    assert.equal(await cb.isChecked(), false, 'standardmäßig aus');
    let calls = 0;
    await page.route(/\/api\/extract$/, (r) => {
      const body = JSON.parse(r.request().postData() || '{}');
      if (body.image) calls++;
      r.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          data: body.image
            ? {
                number: 'GK 513',
                dep: '15:25',
                arr: '17:55',
                from: 'NRT',
                to: 'FUK',
                terminal: '3',
                gate: '',
                seat: '',
                note: '',
                kind: '',
              }
            : null,
        }),
      });
    });
    const id = await page.evaluate(() => {
      places[1].transit = null;
      saveData();
      return places[1].id;
    });
    const runWith = () =>
      page.evaluate((id) => {
        const c = document.createElement('canvas');
        c.width = 400;
        c.height = 300;
        c.getContext('2d').fillRect(0, 0, 10, 10);
        return window.bookingRead.applyTransit('leg:' + id, 'nichts Lesbares', null, false, c);
      }, id);
    // Aus: keine Bildanfrage, nichts eingetragen
    await runWith();
    assert.equal(calls, 0);
    assert.equal(await page.evaluate((id) => places.find((p) => p.id === id).transit, id), null);
    // Ein: Bild-KI liest, Prüfdialog nennt sie als Quelle
    await cb.check();
    assert.equal(await page.evaluate(() => window.bookingRead.visionEnabled()), true);
    const run = runWith();
    const review = page.locator('#modal-booking-review');
    await review.locator('[data-br="ok"]').waitFor({ timeout: 15000 });
    assert.match(await review.innerText(), /Bild-KI \(Cloudflare\)/);
    assert.equal(await review.locator('#br-from').inputValue(), 'Tokyo Narita (NRT)');
    await review.locator('[data-br="ok"]').click();
    await run;
    assert.equal(calls, 1);
    const tr = await page.evaluate((id) => places.find((p) => p.id === id).transit, id);
    assert.equal(tr.train, 'GK 513');
    assert.equal(tr.arr, '17:55');
    assert.deepEqual(errors, []);
  },
);

t('Prüfdialog: fehlende Angaben als „nicht gefunden“; Hotel übernimmt Check-out-Zeit', async () => {
  await open();
  await go('view-places', 'Stationen');
  // Verbindung: nur Zug und Abfahrt im Text
  const id = await page.evaluate(() => places[1].id);
  const run = page.evaluate(
    (id) => window.bookingRead.applyTransit('leg:' + id, 'Nozomi 215\nAbfahrt 09:33', null, false),
    id,
  );
  const review = page.locator('#modal-booking-review');
  await review.locator('[data-br="ok"]').waitFor({ timeout: 10000 });
  const txt = await review.innerText();
  assert.match(txt, /Nicht gefunden: [^\n]*Ankunft[^\n]*Terminal[^\n]*Sitz/);
  assert.equal((await review.locator('.br-missing').count()) >= 4, true);
  assert.equal(await review.locator('#br-train').inputValue(), 'Nozomi 215');
  await review.locator('[data-br="cancel"]').click();
  await run;
  // Hotel: Name und Check-out aus der Bestätigung
  await page.evaluate(() => {
    window.Tesseract = {
      recognize: async () => ({
        data: {
          text: 'Booking confirmed\nHotel: Hotel Gracery Shinjuku\nCheck-in ab 15:00\nCheck-out: bis 10:00 Uhr',
        },
      }),
    };
  });
  const card = page.locator('#placesList .place-card.station >> nth=0');
  await card.locator('.station-head').click();
  await card.locator('.att-add').click();
  await page.waitForFunction(() => document.getElementById('modal-doc').open);
  await page.setInputFiles('#docFileInput', {
    name: 'buchung.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await page.fill('#doc-title', 'Hotelbestätigung');
  await page.click('#docSaveBtn');
  await review.locator('[data-br="ok"]').waitFor({ timeout: 15000 });
  assert.equal(await review.locator('#br-checkout').inputValue(), '10:00');
  await review.locator('[data-br="ok"]').click();
  await page.waitForFunction(
    () => places[0].checkout === '10:00' && places[0].hotel === 'Hotel Gracery Shinjuku',
    null,
    { timeout: 10000 },
  );
  assert.deepEqual(errors, []);
});

t(
  'Standorte: Stadt statt Präfektur; Etappen-Route endet am Hotel (Name), nicht an der Stationsmitte',
  async () => {
    await open();
    const nomi = [
      {
        lat: '32.6450475',
        lon: '130.6341345',
        addresstype: 'province',
        display_name: '熊本県, 日本',
        name: '熊本県',
      },
      {
        lat: '32.8033909',
        lon: '130.7082737',
        addresstype: 'city',
        display_name: '熊本市, 熊本県, 日本',
        name: '熊本市',
      },
    ];
    await page.route(/nominatim\.openstreetmap\.org\/search/, (r) =>
      r.fulfill({
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(nomi),
      }),
    );
    const r = await page.evaluate(async () => {
      const pick = pickSettlement([
        { lat: '32.64', lon: '130.63', addresstype: 'province' },
        { lat: '32.80', lon: '130.70', addresstype: 'city' },
      ]);
      // Station liegt auf dem Präfektur-Mittelpunkt → wird auf die Stadt korrigiert
      places[2].name = 'Kumamoto';
      places[2].lat = 32.6450475;
      places[2].lng = 130.6341345;
      localStorage.removeItem('tp_geofix_v1');
      await fixRegionStations();
      // Route der Etappe: Hotel ohne Koordinaten → Hotelname als Ziel
      places[2].hotel = 'Kumamoto Hotel Castle';
      places[2].hotelLat = null;
      places[2].hotelLng = null;
      const info = window.transit.legInfo(1);
      return {
        pick,
        lat: places[2].lat,
        again: (await fixRegionStations(), places[2].lat),
        gmaps: decodeURIComponent(info.gmaps),
      };
    });
    assert.equal(r.pick.lat, 32.8);
    assert.equal(r.lat, 32.8033909);
    assert.equal(r.again, 32.8033909);
    assert.match(r.gmaps, /destination=Kumamoto Hotel Castle, Kumamoto/);
    assert.match(r.gmaps, /origin=35\.0094,135\.76/); // Hotel Kyoto mit Koordinaten
    assert.deepEqual(errors, []);
  },
);

t('Etappe: Entfernung und Dauer immer zuerst; mit Abfahrt und Ankunft echte Dauer', async () => {
  await open();
  await go('view-places', 'Stationen');
  await page.evaluate(() => {
    places[1].transit = {
      train: 'Nozomi 215',
      dep: '09:33',
      arr: '11:48',
      from: '',
      terminal: '',
      gate: '',
      seat: '12A',
      note: '',
    };
    saveData();
  });
  const line = await page
    .locator('#placesList .transit-leg', { hasText: 'Weiter nach Kyoto' })
    .locator(':scope > summary')
    .innerText();
  assert.match(line, /Zug · ca\. \d+ km · 2 Std\. 15 Min\. · Nozomi 215 · ab 09:33/);
  // Ohne Buchung: Schätzung
  await page.evaluate(() => {
    places[1].transit = null;
    saveData();
  });
  assert.match(
    await page
      .locator('#placesList .transit-leg', { hasText: 'Weiter nach Kyoto' })
      .locator(':scope > summary')
      .innerText(),
    /Zug · ca\. \d+ km · ca\. /,
  );
  assert.deepEqual(errors, []);
});

t(
  'Aktivitäten: die nächsten zuerst – egal welche Quelle schneller antwortet; Nachladen bringt nur weiter entfernte',
  async () => {
    await open();
    const cors = { 'access-control-allow-origin': '*' };
    await fakeWorker({
      // Schnelle Quelle mit WEITER entfernten Orten …
      geoapify: () => ({
        features: [
          ['Far Gallery', 35.04, 135.78, 'Q901'],
          ['Farther Temple', 35.05, 135.79, 'Q902'],
          ['Farthest Shrine', 35.06, 135.8, 'Q903'],
        ].map(([n, lat, lng, q]) => ({
          properties: { name: n, categories: ['tourism.sights'], wiki_and_media: { wikidata: q } },
          geometry: { coordinates: [lng, lat] },
        })),
      }),
      // … langsame Quelle mit den NÄCHSTEN (Hotel Kyoto: 35.0094, 135.76)
      'otm.radius': async () => {
        await new Promise((x) => setTimeout(x, 800));
        return [
          {
            name: 'Nijo Castle',
            kinds: 'historic,castles',
            rate: 7,
            xid: 'a',
            point: { lat: 35.0142, lon: 135.7481 },
          },
          {
            name: 'Kyoto Imperial Palace',
            kinds: 'historic,castles',
            rate: 7,
            xid: 'b',
            point: { lat: 35.025, lon: 135.762 },
          },
        ];
      },
    });
    // alle drei haben einen englischen Wikipedia-Artikel → zählen als Sehenswürdigkeit
    await page.route(/wikidata\.org\/w\/api\.php.*sitelinks/, (r) => {
      const ids = decodeURIComponent(new URL(r.request().url()).searchParams.get('ids')).split('|');
      r.fulfill({
        contentType: 'application/json',
        headers: cors,
        body: JSON.stringify({
          entities: Object.fromEntries(
            ids.map((id) => [id, { sitelinks: { enwiki: { title: 'X ' + id } } }]),
          ),
        }),
      });
    });
    const first = await page.evaluate(async () => {
      acts = acts.filter((a) => a.topPlace !== 'Kyoto');
      await loadCategory('Kyoto', CATS[0], true, 2);
      return acts.filter((a) => a.topPlace === 'Kyoto').map((a) => a.title);
    });
    assert.deepEqual(first.sort(), ['Kyoto Imperial Palace', 'Nijo Castle']);
    // „Weitere laden“: die nächstnäheren aus derselben Abfrage, nichts Näheres taucht später auf
    const second = await page.evaluate(async () => {
      await loadCategory('Kyoto', CATS[0], true, 4);
      return acts.filter((a) => a.topPlace === 'Kyoto').map((a) => a.title);
    });
    assert.deepEqual(second.slice(2).sort(), ['Far Gallery', 'Farther Temple']);
  },
);

t(
  'Aktivitäten: Stadtteile, Schulen, Bahnhöfe sind keine Sehenswürdigkeiten; Karte mit Route-Knopf und kurzer Kopfzeile',
  async () => {
    const seed = FIXTURE();
    const sight = (id, title, desc, extra = {}) => ({
      id,
      topPlace: 'Tokio',
      type: '🏯 Sehenswürdigkeit',
      title,
      desc,
      lat: 35.68,
      lng: 139.75,
      ...extra,
    });
    seed.tp_acts = JSON.stringify([
      sight(1, 'Kojimachi', 'Kōjimachi ist ein Bezirk in Chiyoda, Tokio.'),
      sight(2, 'Kojimachi Gakuen', 'Kojimachi Gakuen is a private girls school in Tokyo.'),
      sight(3, 'Kaiserpalast', 'Der Kaiserpalast ist die Residenz des japanischen Kaisers.'),
      sight(4, 'Shibuya', 'Shibuya ist ein Bezirk in Tokio.', { favorite: true }),
    ]);
    await open(seed);
    assert.deepEqual(await page.evaluate(() => acts.map((a) => a.title).sort()), [
      'Kaiserpalast',
      'Shibuya',
    ]);
    await go('view-activities', 'Aktivitäten');
    const card = page.locator('#activitiesList .act-card', { hasText: 'Kaiserpalast' });
    // Art als Etikett am Bild; Kopfzeile nur Entfernung (Ort steht im gewählten Filter)
    assert.equal((await card.locator('.act-tag').innerText()).trim(), 'Sehenswürdigkeit');
    assert.match(await card.locator('.act-type').innerText(), /^[\d,]+ (m|km) vom Hotel$/);
    assert.equal((await card.locator('.btn-nav-act').innerText()).trim(), 'Route');
    assert.equal(
      await card.locator('.btn-map-act').getAttribute('aria-label'),
      'Auf der Karte zeigen',
    );
    // Buttons bleiben in der Karte (kein Überlauf)
    const over = await card.evaluate((c) => {
      const r = c.getBoundingClientRect();
      return [...c.querySelectorAll('.act-btns > *')].some(
        (b) => b.getBoundingClientRect().right > r.right + 0.5,
      );
    });
    assert.equal(over, false);
    assert.deepEqual(errors, []);
  },
);

t(
  'Puter: Kurzinfo verbessern fasst den Wikipedia-Text zusammen; ohne Puter kein Knopf',
  async () => {
    const seed = FIXTURE();
    seed.tp_acts = JSON.stringify([
      {
        id: 7,
        topPlace: 'Tokio',
        type: '🏯 Sehenswürdigkeit',
        title: 'Imperial Palace',
        desc: 'Ein Palast.',
        lat: 35.685,
        lng: 139.752,
      },
    ]);
    await open(seed);
    const wdJson = (r, body) =>
      r.fulfill({
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(body),
      });
    await page.route(/wikipedia\.org\/w\/api\.php.*prop=pageprops/, (r) =>
      wdJson(r, {
        query: { pages: [{ title: 'Imperial Palace', pageprops: { wikibase_item: 'Q170512' } }] },
      }),
    );
    await page.route(/wikidata\.org/, (r) =>
      wdJson(r, {
        entities: {
          Q170512: {
            claims: {
              P625: [
                { mainsnak: { datavalue: { value: { latitude: 35.6825, longitude: 139.7521 } } } },
              ],
            },
            sitelinks: { enwiki: { title: 'Tokyo Imperial Palace' } },
          },
        },
      }),
    );
    await page.route(/wikipedia\.org\/w\/api\.php.*prop=extracts/, (r) =>
      r.fulfill({
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({
          query: {
            pages: [
              {
                extract:
                  'The Tokyo Imperial Palace is the main residence of the Emperor of Japan. It is a large park-like area with moats and gates. The East Gardens are open to the public.',
              },
            ],
          },
        }),
      }),
    );
    await go('view-activities', 'Aktivitäten');
    assert.equal(await page.locator('.act-desc-improve').count(), 0);
    let prompt = '';
    await page.exposeFunction('__puterAsk', (t) => {
      prompt = t;
    });
    await page.evaluate(() => {
      puterFrame = {};
      puterState.signedIn = true;
      window.puterChat = async (t) => {
        await window.__puterAsk(t);
        return 'Der Kaiserpalast ist die Residenz des japanischen Kaisers. Wassergräben und Tore umgeben die weitläufige Anlage, die Ostgärten sind frei zugänglich.';
      };
      renderActs();
    });
    await page.locator('.act-desc-improve').click();
    await page.waitForFunction(() => acts[0].descPuter === true);
    assert.match(prompt, /AUSSCHLIESSLICH Fakten aus dem Quelltext/);
    assert.match(prompt, /main residence of the Emperor/);
    assert.match(
      await page.locator('#activitiesList .act-desc').first().innerText(),
      /Residenz des japanischen Kaisers/,
    );
    assert.equal(
      await page.locator('.act-desc-improve').count(),
      0,
      'Knopf verschwindet nach dem Verbessern',
    );
    assert.deepEqual(errors, []);
  },
);

t(
  'Quellen: Wikidata, Wikipedia (de/en/ja), Wikivoyage und OSM ergeben Kurzinfo, Auszeichnung und Quellenangabe',
  async () => {
    const seed = FIXTURE();
    seed.tp_acts = JSON.stringify([
      {
        id: 8,
        topPlace: 'Kyoto',
        type: '🏯 Sehenswürdigkeit',
        title: 'Kinkaku-ji',
        desc: 'Ein Tempel.',
        lat: 35.0394,
        lng: 135.7292,
      },
      {
        id: 9,
        topPlace: 'Kyoto',
        type: '🏯 Sehenswürdigkeit',
        title: 'Mein Tempel',
        desc: 'Selbst geschrieben.',
        lat: 35.03,
        lng: 135.73,
        descEdited: true,
      },
    ]);
    await open(seed);
    const cors = { 'access-control-allow-origin': '*' };
    const json = (r, body) =>
      r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    const seen = [];
    await page.route(/wikipedia\.org|wikidata\.org|wikivoyage\.org|overpass/, (r) => {
      const u = decodeURIComponent(r.request().url());
      seen.push(u.replace(/\?.*/, '') + ' ' + (u.match(/action=(\w+)/) || [])[1]);
      if (/wikipedia.*pageprops/.test(u))
        return json(r, {
          query: { pages: [{ title: 'Kinkaku-ji', pageprops: { wikibase_item: 'Q190180' } }] },
        });
      if (/wikidata.*props=claims/.test(u))
        return json(r, {
          entities: {
            Q190180: {
              claims: {
                P625: [
                  {
                    mainsnak: { datavalue: { value: { latitude: 35.0395, longitude: 135.7285 } } },
                  },
                ],
                P17: [{ mainsnak: { datavalue: { value: { id: 'Q17' } } } }],
                P31: [{ mainsnak: { datavalue: { value: { id: 'Q44539' } } } }],
                P1435: [{ mainsnak: { datavalue: { value: { id: 'Q9259' } } } }],
                P571: [{ mainsnak: { datavalue: { value: { time: '+1397-00-00T00:00:00Z' } } } }],
              },
              sitelinks: {
                dewiki: { title: 'Kinkaku-ji' },
                enwiki: { title: 'Kinkaku-ji' },
                jawiki: { title: '鹿苑寺' },
              },
            },
          },
        });
      if (/wikidata.*props=labels/.test(u))
        return json(r, {
          entities: {
            Q44539: { labels: { de: { value: 'Tempel' } } },
            Q9259: { labels: { de: { value: 'UNESCO-Welterbe' } } },
          },
        });
      if (/de\.wikipedia.*extracts/.test(u))
        return json(r, {
          query: { pages: [{ extract: 'Der Kinkaku-ji ist ein buddhistischer Tempel in Kyōto.' }] },
        });
      if (/en\.wikipedia.*extracts/.test(u))
        return json(r, {
          query: {
            pages: [
              {
                extract:
                  'Kinkaku-ji, the Temple of the Golden Pavilion, is a Zen Buddhist temple whose top two floors are covered in gold leaf.',
              },
            ],
          },
        });
      if (/ja\.wikipedia.*extracts/.test(u))
        return json(r, {
          query: { pages: [{ extract: '鹿苑寺は京都市北区にある臨済宗相国寺派の寺院。' }] },
        });
      if (/en\.wikivoyage.*list=search/.test(u))
        return json(r, { query: { search: [{ title: 'Kyoto/North' }] } });
      if (/en\.wikivoyage.*action=parse/.test(u))
        return json(r, {
          parse: {
            wikitext:
              '* {{see | name=Kinkaku-ji | wikidata=Q190180 | content=The famous Golden Pavilion, best photographed across the mirror pond in the morning.}}',
          },
        });
      if (/wikivoyage/.test(u)) return json(r, { query: { search: [] }, parse: { wikitext: '' } });
      if (/overpass/.test(u))
        return json(r, {
          elements: [
            { tags: { fee: 'yes', wheelchair: 'limited', opening_hours: 'Mo-Su 09:00-17:00' } },
          ],
        });
      return r.abort();
    });
    // Zusammenfassung über die eigene Worker-KI: sie bekommt die gesammelten Quellen als Text
    let prompt = '';
    await page.route(/\/api\/summarize$/, (r) => {
      prompt = JSON.parse(r.request().postData()).text || '';
      r.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          text: 'Der Goldene Pavillon ist ein Zen-Tempel, dessen obere Stockwerke mit Blattgold überzogen sind. Am schönsten spiegelt er sich morgens im Teich.',
        }),
      });
    });
    await resetAi();
    await page.evaluate(() => enrichActs());
    await page.waitForFunction(
      () => acts.find((a) => a.id === 8)?.srcV === window.actSources.SRC_VERSION,
      null,
      { timeout: 15000 },
    );
    const a = await page.evaluate(() => acts.find((x) => x.id === 8));
    assert.equal(a.wikidata, 'Q190180');
    assert.deepEqual(a.badges, ['UNESCO-Welterbe']);
    assert.match(a.desc, /Blattgold/);
    assert.deepEqual(a.descSrc, ['Wikivoyage', 'Wikipedia', 'Wikidata']);
    assert.match(prompt, /Wikivoyage \(en\)\] The famous Golden Pavilion/);
    assert.match(prompt, /Wikipedia \(ja\)\] 鹿苑寺/);
    assert.match(prompt, /Entstanden: 1397/);
    assert.match(prompt, /Eintritt: kostenpflichtig/);
    // Selbst bearbeitete Kurzinfo bleibt
    assert.equal(
      await page.evaluate(() => acts.find((x) => x.id === 9).desc),
      'Selbst geschrieben.',
    );
    await go('view-activities', 'Aktivitäten');
    await page.locator('#activityFilters .chip', { hasText: 'Kyoto' }).first().click(); // Station wählen
    const card = page.locator('#activitiesList .act-card', { hasText: 'Kinkaku-ji' });
    assert.equal(await card.locator('.act-badge').innerText(), 'UNESCO-Welterbe');
    assert.match(
      await card.locator('.act-src').innerText(),
      /Quellen: Wikivoyage, Wikipedia, Wikidata/,
    );
    // KI-Tipp: eigenes Label vor den übrigen Auszeichnungen
    await page.evaluate(() => {
      acts.find((x) => x.id === 8).aiTip = true;
      renderActs();
    });
    assert.deepEqual(await card.locator('.act-badge').allInnerTexts(), [
      'KI-Tipp',
      'UNESCO-Welterbe',
    ]);
    assert.deepEqual(errors, []);
  },
);

t(
  'Restaurants: alte Platzhalter lesbar, Bild aus OSM/Mapillary, Bewertung von Tripadvisor; Sehenswürdigkeit: Wikidata-Bild',
  async () => {
    const seed = FIXTURE();
    seed.tp_acts = JSON.stringify([
      {
        id: 21,
        topPlace: 'Tokio',
        type: '🍣 Restaurant',
        title: '管乃屋',
        titleDe: 'Das Haushalt',
        lat: 35.68,
        lng: 139.76,
        desc: 'Restaurant (Das Catering, japanisches Restaurant) in 管乃屋, 熊本高森線, Chuo Ward, Tokio, 860-8601, Japan, Tokio.',
      },
      {
        id: 22,
        topPlace: 'Tokio',
        type: '🍣 Restaurant',
        title: 'Ramen Bar',
        desc: 'Restaurant · Ramen · Tokio',
        lat: 35.7,
        lng: 139.7,
      },
      {
        id: 23,
        topPlace: 'Tokio',
        type: '🏯 Sehenswürdigkeit',
        title: 'Tokyo Tower',
        desc: 'Turm.',
        lat: 35.6586,
        lng: 139.7454,
        wikidata: 'Q183536',
      },
    ]);
    await open(seed);
    const cors = { 'access-control-allow-origin': '*' };
    const json = (r, body) =>
      r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    await fakeWorker({
      mapillary: () => ({
        data: [
          {
            id: '1',
            thumb_1024_url: 'https://img.example/street.jpg',
            computed_geometry: { coordinates: [139.7, 35.7] },
          },
        ],
      }),
      'ta.search': (q) => ({
        data: [{ location_id: '777', name: q.get('q') === 'Ramen Bar' ? 'Ramen Bar' : 'Other' }],
      }),
      'ta.details': (q) =>
        q.get('id') === '777'
          ? { rating: '4.5', num_reviews: '321', web_url: 'https://www.tripadvisor.com/x' }
          : {},
    });
    await page.route(/wikidata\.org|overpass|commons\.wikimedia\.org\/w\/api/, (r) => {
      const u = decodeURIComponent(r.request().url());
      // Mit Artikeln in Wikipedia: gilt als bekannte Sehenswürdigkeit und bleibt in der Liste
      if (/wikidata.*Q183536/.test(u))
        return json(r, {
          entities: {
            Q183536: {
              claims: {
                P18: [{ mainsnak: { datavalue: { value: 'Tokyo Tower 2023.jpg' } } }],
                P625: [
                  {
                    mainsnak: { datavalue: { value: { latitude: 35.6586, longitude: 139.7454 } } },
                  },
                ],
              },
              sitelinks: { enwiki: { title: 'Tokyo Tower' }, dewiki: { title: 'Tokyo Tower' } },
            },
          },
        });
      if (/overpass/.test(u) && /35\.68,139\.76/.test(u))
        return json(r, {
          elements: [{ tags: { name: '管乃屋', wikimedia_commons: 'File:Kannoya.jpg' } }],
        });
      if (/overpass/.test(u)) return json(r, { elements: [] });
      return json(r, {});
    });
    // Bilder werden erst gespeichert, wenn sie wirklich laden: kleines PNG ausliefern, Wikimedia nur in Standardbreite
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    const imgAsked = [];
    await page.route(/img\.example|Special:FilePath/, (r) => {
      imgAsked.push(r.request().url());
      return r.fulfill({ contentType: 'image/png', headers: cors, body: png });
    });
    // Migration beim Laden
    const a = await page.evaluate(() => acts.find((x) => x.id === 21));
    assert.equal(a.desc, 'Restaurant · Japanische Küche · Chuo Ward, Tokio');
    assert.ok(!a.titleDe, 'keine Übersetzung des Restaurantnamens');
    await go('view-activities', 'Aktivitäten');
    await page.evaluate(() => {
      setFilter('Tokio');
      renderActs();
    });
    assert.equal(
      await page
        .locator('#activitiesList .act-card', { hasText: 'Japanische Küche' })
        .locator('.act-title')
        .innerText(),
      '管乃屋',
    );
    await page.waitForFunction(
      () =>
        acts.find((x) => x.id === 21).imgUrl &&
        acts.find((x) => x.id === 22).imgUrl &&
        acts.find((x) => x.id === 23).imgUrl,
      null,
      { timeout: 15000 },
    );
    const imgs = await page.evaluate(() =>
      [21, 22, 23].map((id) => acts.find((x) => x.id === id).imgUrl),
    );
    assert.match(imgs[0], /Special:FilePath\/Kannoya\.jpg/);
    assert.equal(imgs[1], 'https://img.example/street.jpg');
    assert.match(imgs[2], /Special:FilePath\/Tokyo%20Tower%202023\.jpg/);
    // Immer dieselbe Breite (passend zur Anzeige), damit der Browser-Cache greift
    const widths = new Set(
      imgAsked.filter((u) => /Special:FilePath/.test(u)).map((u) => u.match(/width=(\d+)/)?.[1]),
    );
    assert.equal(widths.size, 1, 'nur eine Breite: ' + imgAsked.join(' '));
    assert.ok(
      +[...widths][0] >= 390 && +[...widths][0] <= 960,
      'Breite passend zur Anzeige: ' + [...widths],
    );
    await page.waitForFunction(() => acts.find((x) => x.id === 22).rating?.stars === 4.5, null, {
      timeout: 15000,
    });
    assert.deepEqual(await page.evaluate(() => acts.find((x) => x.id === 22).rating), {
      stars: 4.5,
      count: 321,
      source: 'Tripadvisor',
      url: 'https://www.tripadvisor.com/x',
    });
    await page.waitForFunction(() =>
      /Bewertung von Tripadvisor/.test(document.querySelector('#activitiesList')?.innerText || ''),
    );
    assert.match(
      await page
        .locator('#activitiesList .act-card', { hasText: 'Japanische Küche' })
        .locator('.act-rating')
        .innerText(),
      /Bewertungen auf Google Maps/,
    );
    assert.deepEqual(errors, []);
  },
);

t('Bilder: Commons „zeigt“, Wikivoyage-Eintrag und zuletzt Openverse springen ein', async () => {
  const seed = FIXTURE();
  const sight = (id, title, extra = {}) => ({
    id,
    topPlace: 'Tokio',
    type: '🏯 Sehenswürdigkeit',
    title,
    desc: 'Ort.',
    notes: 'merken',
    lat: 35.6 + id / 1000,
    lng: 139.7,
    ...extra,
  });
  seed.tp_acts = JSON.stringify([
    sight(41, 'Burg Alpha', { wikidata: 'Q111' }),
    sight(42, 'Beta Garden'),
    sight(43, 'Gamma Shrine', { imgTried: Date.now() }),
  ]);
  await open(seed);
  assert.equal(
    await page.evaluate(() => acts.find((x) => x.id === 43).imgTried),
    undefined,
    'neue Quellen: alte Fehlversuche vergessen',
  );
  const cors = { 'access-control-allow-origin': '*' };
  const json = (r, body) =>
    r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
  const asked = [];
  await page.route(
    /wikidata\.org|wikipedia\.org|wikivoyage\.org|overpass|commons\.wikimedia\.org\/w\/api|api\.openverse\.org/,
    (r) => {
      const u = decodeURIComponent(r.request().url());
      asked.push(u);
      if (/haswbstatement:P180=Q111/.test(u))
        return json(r, {
          query: {
            pages: [
              {
                title: 'File:Alpha castle.jpg',
                index: 1,
                imageinfo: [{ mime: 'image/jpeg', thumburl: 'https://img.example/alpha.jpg' }],
              },
            ],
          },
        });
      if (/commons.*titles=File:Beta_Garden\.jpg/.test(u))
        return json(r, {
          query: {
            normalized: [{ from: 'File:Beta_Garden.jpg', to: 'File:Beta Garden.jpg' }],
            pages: [
              {
                title: 'File:Beta Garden.jpg',
                imageinfo: [{ mime: 'image/jpeg', thumburl: 'https://img.example/beta.jpg' }],
              },
            ],
          },
        });
      if (/wikivoyage.*list=search/.test(u))
        return json(r, {
          query: { search: /Beta Garden/.test(u) ? [{ title: 'Tokio/Mitte' }] : [] },
        });
      if (/wikivoyage.*action=parse/.test(u) && /page=Tokio\/Mitte/.test(u))
        return json(r, {
          parse: {
            wikitext: '* {{see | name=Beta Garden | image=Beta_Garden.jpg | content=Garten.}}',
          },
        });
      if (/openverse/.test(u))
        return json(r, {
          results: /Gamma Shrine/.test(u)
            ? [
                {
                  title: 'Gamma Tower',
                  thumbnail: 'https://img.example/wrong.jpg',
                  tags: [{ name: 'tokio' }],
                },
                {
                  title: 'Gamma Shrine at dusk',
                  thumbnail: 'https://img.example/gamma.jpg',
                  tags: [{ name: 'Tokio' }, { name: 'japan' }],
                },
              ]
            : [],
        });
      return json(r, {
        query: { pages: [], search: [], geosearch: [] },
        entities: {},
        elements: [],
        parse: { wikitext: '' },
      });
    },
  );
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  await page.route(/img\.example|Special:FilePath/, (r) =>
    r.fulfill({ contentType: 'image/png', headers: cors, body: png }),
  );
  await page.setViewportSize({ width: 390, height: 2400 }); // alle drei Karten im Sichtbereich (Bilder laden erst dort)
  await go('view-activities', 'Aktivitäten');
  await page.evaluate(() => {
    setFilter('Tokio');
    renderActs();
  });
  await page
    .waitForFunction(
      () => [41, 42, 43].every((id) => acts.find((x) => x.id === id)?.imgUrl),
      null,
      { timeout: 20000 },
    )
    .catch(async (e) => {
      console.log(
        await page.evaluate(
          () =>
            [...document.querySelectorAll('#activitiesList .act-card')]
              .map((c) => c.dataset.actId + ':' + c.querySelector('.act-title').innerText)
              .join(' | ') +
            ' tried=' +
            acts.find((x) => x.id === 41).imgTried +
            ' wd=' +
            acts.find((x) => x.id === 41).wikidata,
        ),
        asked.filter((u) => /Q111|Alpha/.test(u)),
      );
      throw e;
    });
  assert.deepEqual(
    await page.evaluate(() => [41, 42, 43].map((id) => acts.find((x) => x.id === id).imgUrl)),
    [
      'https://img.example/alpha.jpg',
      'https://img.example/beta.jpg',
      'https://img.example/gamma.jpg',
    ],
  );
  assert.deepEqual(errors, []);
});

t(
  'Bilder: Scheitert die Suche am Netz, sucht die Karte beim nächsten Anzeigen erneut (kein 3-Tage-Merker)',
  async () => {
    const seed = FIXTURE();
    seed.tp_acts = JSON.stringify([
      {
        id: 51,
        topPlace: 'Tokio',
        type: '🏯 Sehenswürdigkeit',
        title: 'Delta Tower',
        desc: 'Ort.',
        notes: 'merken',
        lat: 35.65,
        lng: 139.74,
        wikidata: 'Q555',
      },
    ]);
    await open(seed);
    const cors = { 'access-control-allow-origin': '*' };
    const json = (r, body) =>
      r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    let online = false;
    await page.route(
      /wikidata\.org|wikipedia\.org|wikivoyage\.org|overpass|commons\.wikimedia\.org\/w\/api|api\.openverse\.org/,
      (r) => {
        if (!online) return r.abort('internetdisconnected');
        const u = decodeURIComponent(r.request().url());
        if (/haswbstatement:P180=Q555/.test(u))
          return json(r, {
            query: {
              pages: [
                {
                  title: 'File:Delta tower.jpg',
                  index: 1,
                  imageinfo: [{ mime: 'image/jpeg', thumburl: 'https://img.example/delta.jpg' }],
                },
              ],
            },
          });
        return json(r, {
          query: { pages: [], search: [], geosearch: [] },
          entities: {},
          elements: [],
          parse: { wikitext: '' },
        });
      },
    );
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    await page.route(/img\.example|Special:FilePath/, (r) =>
      r.fulfill({ contentType: 'image/png', headers: cors, body: png }),
    );
    const logs = [];
    page.on('console', (m) => logs.push(m.text()));
    await go('view-activities', 'Aktivitäten');
    await page.evaluate(() => {
      setFilter('Tokio');
      renderActs();
    });
    await page.waitForFunction(() => true);
    await new Promise((r) => {
      const t0 = Date.now();
      const tick = () =>
        logs.some((l) => /Delta Tower: Bildersuche am Netz gescheitert/.test(l)) ||
        Date.now() - t0 > 20000
          ? r()
          : setTimeout(tick, 100);
      tick();
    });
    assert.ok(
      logs.some((l) => /Delta Tower: Bildersuche am Netz gescheitert/.test(l)),
      'Log nennt den Netzfehler',
    );
    assert.equal(
      await page.evaluate(() => acts.find((x) => x.id === 51).imgTried),
      undefined,
      'kein „kein Bild“-Merker nach Netzfehler',
    );
    // Netz wieder da: beim nächsten Anzeigen kommt das Bild
    online = true;
    await page.evaluate(() => renderActs());
    await page.waitForFunction(() => acts.find((x) => x.id === 51)?.imgUrl, null, {
      timeout: 20000,
    });
    assert.equal(
      await page.evaluate(() => acts.find((x) => x.id === 51).imgUrl),
      'https://img.example/delta.jpg',
    );
    assert.deepEqual(errors, []);
  },
);

t(
  'Ausflug: Tagesausflüge aus Wikivoyage „Go next“ und KI, 12–200 km; Parks in der Stadt fliegen raus',
  async () => {
    const seed = FIXTURE();
    seed.tp_acts = JSON.stringify([
      {
        id: 31,
        topPlace: 'Kyoto',
        type: '🏔️ Ausflug',
        title: 'Kamogawa Park',
        desc: 'Park.',
        lat: 35.02,
        lng: 135.77,
      },
      {
        id: 32,
        topPlace: 'Kyoto',
        type: '🏔️ Ausflug',
        title: 'Mein Park',
        desc: 'Park.',
        lat: 35.02,
        lng: 135.77,
        favorite: true,
      },
    ]);
    await open(seed);
    assert.deepEqual(
      await page.evaluate(() => acts.filter((a) => a.type === '🏔️ Ausflug').map((a) => a.title)),
      ['Mein Park'],
    );
    const cors = { 'access-control-allow-origin': '*' };
    const json = (r, body) =>
      r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    await page.route(/wikivoyage\.org|wikipedia\.org|pollinations/, (r) => {
      const u = decodeURIComponent(r.request().url());
      if (/pollinations/.test(u))
        return json(r, {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  d: [
                    { name: 'Nara', en: 'Nara, Nara' },
                    { name: 'Phantasia', en: 'Phantasia Town' },
                  ],
                }),
              },
            },
          ],
        });
      if (/en\.wikivoyage.*action=parse/.test(u))
        return json(r, {
          parse: {
            wikitext:
              '== Go next ==\n* [[Arashiyama]] – bamboo\n* [[Amanohashidate]] – sandbar\n* [[Gion]] – district in town',
          },
        });
      if (/en\.wikivoyage.*prop=coordinates/.test(u))
        return json(r, {
          query: {
            pages: [
              {
                title: 'Arashiyama',
                coordinates: [{ lat: 35.0094, lon: 135.6668 }],
                extract: 'Arashiyama is a district on the western outskirts of Kyoto.',
              },
              {
                title: 'Amanohashidate',
                coordinates: [{ lat: 35.5697, lon: 135.1913 }],
                extract:
                  'Amanohashidate is a sandbar, one of the three most scenic views of Japan, popular as a day trip.',
              },
              {
                title: 'Gion',
                coordinates: [{ lat: 35.0037, lon: 135.7788 }],
                extract: 'Gion is the geisha district.',
              },
            ],
          },
        });
      if (/en\.wikipedia.*prop=coordinates/.test(u))
        return json(r, {
          query: {
            normalized: [],
            pages: [
              {
                title: 'Nara, Nara',
                coordinates: [{ lat: 34.6851, lon: 135.8048 }],
                extract:
                  'Nara is the capital city of Nara Prefecture, known for its temples and deer.',
              },
              { title: 'Phantasia Town', missing: true },
            ],
          },
        });
      return json(r, {});
    });
    // KI-Vorschläge kommen zuerst von der eigenen Worker-KI
    await page.route(/\/api\/summarize$/, (r) =>
      r.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          text: JSON.stringify({
            d: [
              { name: 'Nara', en: 'Nara, Nara' },
              { name: 'Phantasia', en: 'Phantasia Town' },
            ],
          }),
        }),
      }),
    );
    await resetAi();
    const titles = await page.evaluate(async () => {
      await loadCategory(
        'Kyoto',
        CATS.find((c) => c.t === '🏔️ Ausflug'),
        true,
        5,
      );
      return acts
        .filter((a) => a.topPlace === 'Kyoto' && a.type === '🏔️ Ausflug')
        .map((a) => a.title)
        .sort();
    });
    assert.deepEqual(titles, ['Amanohashidate', 'Mein Park', 'Nara']);
    await go('view-activities', 'Aktivitäten');
    await page.evaluate(() => {
      setFilter('Kyoto');
      renderActs();
    });
    const nara = page.locator('#activitiesList .act-card', { hasText: 'Nara' });
    assert.equal((await nara.locator('.act-tag').innerText()).trim(), 'Tagesausflug');
    assert.match(
      await nara.locator('.act-type').innerText(),
      /^3\d km vom Hotel · ca\. 45 Min\. Anfahrt$/,
    );
    assert.deepEqual(errors, []);
  },
);

t(
  'Ausflug: unter dem Ziel stehen die Sehenswürdigkeiten vor Ort (Wikivoyage), mit Route',
  async () => {
    const seed = FIXTURE();
    seed.tp_acts = JSON.stringify([
      {
        id: 41,
        topPlace: 'Kyoto',
        type: '🏔️ Ausflug',
        title: 'Nara',
        desc: 'Alte Kaiserstadt.',
        lat: 34.6851,
        lng: 135.8048,
        voyage: { lang: 'en', title: 'Nara' },
      },
    ]);
    await open(seed);
    const cors = { 'access-control-allow-origin': '*' };
    const json = (r, body) =>
      r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    await page.route(/wikivoyage\.org|wikipedia\.org|translate\.googleapis/, (r) => {
      const u = decodeURIComponent(r.request().url());
      if (/translate\.googleapis/.test(u)) {
        const q = new URL(r.request().url()).searchParams.get('q') || '';
        const out = q
          .split('\n')
          .map((l) =>
            l.startsWith('Giant')
              ? 'Riesige Holzhalle mit dem Großen Buddha.'
              : l.startsWith('Park')
                ? 'Park mit zahmen Hirschen.'
                : l,
          )
          .join('\n');
        return json(r, [[[out, q]]]);
      }
      if (/en\.wikivoyage.*action=parse/.test(u))
        return json(r, {
          parse: {
            wikitext:
              '== See ==\n* {{see | name=Todai-ji | lat=34.689 | long=135.8398 | content=Giant wooden hall with the Great Buddha.}}\n* {{see | name=Nara Park | content=Park with tame deer.}}\n== Eat ==\n* {{eat | name=Kakinoha Sushi | content=Sushi.}}',
          },
        });
      return json(r, { query: { geosearch: [], pages: [] } });
    });
    await go('view-activities', 'Aktivitäten');
    await page.evaluate(() => {
      setFilter('Kyoto');
      currentTypeFilter = '🏔️ Ausflug';
      renderActs();
    });
    const card = page.locator('#activitiesList .act-card', { hasText: 'Nara' });
    await card.locator('.act-ideas').waitFor({ timeout: 10000 });
    assert.equal(await card.locator('.act-ideas').evaluate((d) => d.open), false, 'zugeklappt');
    assert.match(await card.locator('.act-ideas > summary').innerText(), /Das gibt es in Nara\s*2/);
    await card.locator('.act-ideas > summary').click();
    assert.deepEqual(await card.locator('.act-idea b').allInnerTexts(), ['Todai-ji', 'Nara Park']);
    assert.match(await card.locator('.act-idea').first().innerText(), /Riesige Holzhalle/);
    assert.match(
      await card.locator('.act-idea-nav').first().getAttribute('href'),
      /destination=34\.689,135\.8398/,
    );
    assert.match(
      await card.locator('.act-idea-nav').nth(1).getAttribute('href'),
      /destination=Nara%20Park%2C%20Nara/,
    );
    assert.equal(await page.evaluate(() => acts[0].ideas.length), 2, 'gespeichert');
    assert.deepEqual(errors, []);
  },
);

t(
  'Ort mit Allerweltsnamen: Bild, Text und Name vom Begriffsartikel werden ersetzt; Umkreisliste nur einmal',
  async () => {
    const seed = FIXTURE();
    const idea = (n) => ({ n, d: 'Text.', lat: 34.7, lng: 135.8, src: 'Wikipedia' });
    const trip = (id, title, more) => ({
      id,
      topPlace: 'Kyoto',
      type: '🏔️ Ausflug',
      title,
      desc: 'Ein schöner Ort bei Kyoto.',
      descDe: true,
      lat: 34.6851,
      lng: 135.8048,
      srcV: 99,
      ideasTried: Date.now(),
      imgTried: Date.now(),
      ...more,
    });
    seed.tp_acts = JSON.stringify([
      trip(61, 'Christmas tree', {
        orig: 'クリスマスの木',
        titleDe: 'Weihnachtsbaum',
        wikidata: 'Q47128',
        desc: 'Ein Weihnachtsbaum ist ein geschmückter Nadelbaum.',
        imgUrl: 'https://thumb.wikimedia.org/x/indoor.jpg?utm_source=en',
        day: day(1),
        notes: 'Fotostopp',
      }),
      trip(62, 'Shirahige Waterfall', { ideas: ['A', 'B', 'C'].map(idea) }),
      trip(63, 'Shirogane Fudo Falls', { ideas: ['C', 'B', 'A'].map(idea) }),
    ]);
    await open(seed);
    await page.route(/wikidata\.org/, (r) =>
      r.fulfill({
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ entities: { Q47128: { id: 'Q47128', claims: {} } } }),
      }),
    );
    await go('view-activities', 'Aktivitäten');
    await page.evaluate(() => {
      setFilter('Kyoto');
      currentTypeFilter = '🏔️ Ausflug';
      renderActs();
    });
    await page.evaluate(() => dropWrongPlaces());
    const a = await page.evaluate(() => acts.find((x) => x.id === 61));
    assert.equal(a.wikidata, '');
    assert.equal(a.imgUrl, null);
    assert.doesNotMatch(a.desc, /Weihnachtsbaum/);
    assert.equal(a.notes, 'Fotostopp');
    assert.equal(a.day, day(1));
    const list = page.locator('#activitiesList');
    await list.getByText('Christmas tree').first().waitFor();
    assert.equal(await list.getByText('Weihnachtsbaum').count(), 0);
    assert.match(
      await list.locator('.act-ideas > summary').innerText(),
      /In der Nähe von Shirahige Waterfall\s*3/,
    );
    assert.match(
      await list.locator('.act-ideas-wait').innerText(),
      /stehen bei „Shirahige Waterfall“/,
    );
    assert.deepEqual(errors, []);
  },
);

t('Ausflug: einzelne Ziele vor Ort einplanen; Abbrechen hinterlässt nichts', async () => {
  const seed = FIXTURE();
  seed.tp_acts = JSON.stringify([
    {
      id: 51,
      topPlace: 'Kyoto',
      type: '🏔️ Ausflug',
      title: 'Nara',
      desc: 'Alte Kaiserstadt.',
      lat: 34.6851,
      lng: 135.8048,
      ideasTried: Date.now(),
      ideas: [
        { n: 'Todai-ji', d: 'Großer Buddha.', lat: 34.689, lng: 135.8398, src: 'Wikivoyage' },
        { n: 'Nara Park', d: 'Hirsche.', lat: null, lng: null, src: 'Wikivoyage' },
      ],
    },
  ]);
  await open(seed);
  await go('view-activities', 'Aktivitäten');
  await page.evaluate(() => {
    setFilter('Kyoto');
    renderActs();
  });
  const trip = () => page.locator('#activitiesList .act-card', { hasText: 'Das gibt es in Nara' });
  await trip().locator('.act-ideas > summary').click();
  // Abbrechen: kein Eintrag bleibt zurück
  await trip().locator('.act-idea-fav').nth(1).click();
  await page.locator('#modal-actday[open]').waitFor();
  await page.locator('#modal-actday').getByRole('button', { name: 'Abbrechen' }).click();
  await page.waitForFunction(() => !acts.some((a) => a.tripOf === 51), null, { timeout: 2000 });
  // Einplanen: wird eigene Aktivität mit Tag
  await trip().locator('.act-idea-fav').first().click();
  await page.locator('#modal-actday[open]').waitFor();
  await page.click('#actday-save');
  assert.equal(
    await trip()
      .locator('.act-ideas')
      .evaluate((d) => d.open),
    true,
    'bleibt nach dem Neuzeichnen aufgeklappt',
  );
  assert.match(await trip().locator('.act-ideas > summary').innerText(), /1 eingeplant/);
  const own = await page.evaluate(() => acts.find((a) => a.tripOf === 51));
  assert.equal(own.title, 'Todai-ji');
  assert.equal(own.favorite, true);
  assert.ok(own.day);
  assert.equal(own.lat, 34.689);
  assert.equal(await trip().locator('.act-idea-fav').first().getAttribute('aria-pressed'), 'true');
  assert.match(
    await page
      .locator('#activitiesList .act-card', { hasText: 'Ausflug Nara' })
      .locator('.act-title')
      .innerText(),
    /Todai-ji/,
  );
  // Aus dem Plan nehmen entfernt das Ziel wieder
  await trip().locator('.act-idea-fav').first().click();
  await page.locator('#modal-actday[open]').waitFor();
  await page.click('#actday-remove');
  await page.waitForFunction(() => !acts.some((a) => a.tripOf === 51), null, { timeout: 2000 });
  assert.deepEqual(errors, []);
});

t(
  'Schlüssel: keiner im App-Code – nur Google und Mapbox eintragbar, gespeicherte Schlüssel der Nutzer bleiben',
  async () => {
    const seed = FIXTURE();
    Object.assign(seed, {
      tp_google_key: 'ALT-G',
      tp_mapbox_key: 'ALT-M',
      tp_otm_key: 'ALT-O',
      tp_geoapify_key: 'ALT-A',
      tp_yelp_key: 'ALT-Y',
      tp_google_key_user: 'MEIN-G',
      tp_mapbox_key_user: 'pk.x',
      tp_otm_key_user: 'O',
      tp_geoapify_key_user: 'G',
      tp_yelp_key_user: 'Y',
      tp_ta_key: 'TA-1',
      tp_mapillary_token: 'MLY|1',
    });
    await open(seed);
    // Nur die Kopien der früher eingebauten Schlüssel verschwinden; alles, was Nutzer eingetragen haben, bleibt
    const gone = ['tp_google_key', 'tp_mapbox_key', 'tp_otm_key', 'tp_geoapify_key', 'tp_yelp_key'];
    assert.deepEqual(
      await page.evaluate((k) => k.map((x) => localStorage.getItem(x)), gone),
      gone.map(() => null),
    );
    const kept = [
      'tp_google_key_user',
      'tp_mapbox_key_user',
      'tp_otm_key_user',
      'tp_geoapify_key_user',
      'tp_yelp_key_user',
      'tp_ta_key',
      'tp_mapillary_token',
    ];
    // Die Werte der Nutzer sind lesbar, liegen aber nur noch verschlüsselt in localStorage (core/secrets.js)
    assert.deepEqual(
      await page.evaluate(async (k) => {
        await tpSecrets.ready;
        return k.map((x) => tpSecrets.get(x));
      }, kept),
      ['MEIN-G', 'pk.x', 'O', 'G', 'Y', 'TA-1', 'MLY|1'],
    );
    const stored = await page.evaluate((k) => k.map((x) => localStorage.getItem(x)), kept);
    assert.ok(
      stored.every((v) => v.startsWith('enc1:')),
      'alle verschlüsselt',
    );
    assert.ok(!stored.join('').match(/MEIN-G|pk\.x|TA-1|MLY/), 'kein Klartext mehr');
    assert.deepEqual(await page.evaluate(() => [googleKey, mapboxKey]), ['MEIN-G', 'pk.x']);
    const src = await page.evaluate(
      async () =>
        (await (await fetch('app.js')).text()) +
        (await (await fetch('index.html')).text()) +
        (await (await fetch('features/actsources.js')).text()),
    );
    assert.doesNotMatch(
      src,
      /deobf\(|AIza[0-9A-Za-z_-]{20,}|pk\.eyJ|maps\.googleapis\.com\/maps\/api\/js/,
    );
    // Einstellungen: zugeklappt, nur die beiden Felder
    await go('view-settings', 'Einstellungen');
    assert.equal(
      await page.locator('[data-expand="set-p-keys"]').getAttribute('aria-expanded'),
      'false',
    );
    await page.click('[data-expand="set-p-keys"]');
    assert.deepEqual(
      await page.locator('#set-p-keys input').evaluateAll((els) => els.map((e) => e.id)),
      ['key-google', 'key-mapbox'],
    );
    assert.equal(await page.inputValue('#key-google'), 'MEIN-G');
    await page.fill('#key-google', 'NEU-G');
    await page.fill('#key-mapbox', '');
    await page.click('#keys-save');
    const after = await page.evaluate(() => [
      googleKey,
      mapboxKey,
      localStorage.getItem('tp_google_key_user'),
      localStorage.getItem('tp_mapbox_key_user'),
    ]);
    assert.deepEqual(after.slice(0, 2), ['NEU-G', '']);
    assert.match(after[2], /^enc1:/);
    assert.ok(!after[2].includes('NEU-G'));
    assert.equal(after[3], null);
    // Nach Neuladen: gleicher Wert (entschlüsselt), Einstellungsfeld gefüllt
    await page.reload();
    await page.waitForFunction(() => typeof tpSecrets !== 'undefined');
    await page.evaluate(() => tpSecrets.ready);
    assert.equal(await page.evaluate(() => tpSecrets.get('tp_google_key_user')), 'NEU-G');
    assert.deepEqual(errors, []);
  },
);

t(
  'Eigener Google-/Mapbox-Schlüssel: direkt beim Dienst; abgelehnt → Worker; übrige Dienste nie direkt',
  async () => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const direct = [],
      proxied = [];
    let googleOk = true;
    // Schon ab dem Start beantwortet: Eine spät scheiternde Startabfrage würde den eigenen Schlüssel sonst abschalten
    const own = (r) => {
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
      const u = r.request().url();
      direct.push(
        /mapbox/.test(u)
          ? 'mapbox:' + new URL(u).searchParams.get('access_token')
          : 'google:' + r.request().headers()['x-goog-api-key'],
      );
      if (/mapbox/.test(u))
        return r.fulfill({
          contentType: 'application/json',
          headers: cors,
          body: JSON.stringify({
            features: [
              {
                properties: { name: 'Tokyo Tower' },
                geometry: { coordinates: [139.7454, 35.6586] },
              },
            ],
          }),
        });
      if (!googleOk)
        return r.fulfill({
          status: 403,
          contentType: 'application/json',
          headers: cors,
          body: '{}',
        });
      return r.fulfill({
        contentType: 'application/json',
        headers: cors,
        body: JSON.stringify({
          places: [
            { rating: 4.2, userRatingCount: 10, location: { latitude: 35.01, longitude: 135.76 } },
          ],
        }),
      });
    };
    await open(
      { ...FIXTURE(), tp_google_key_user: 'MEIN-G', tp_mapbox_key_user: 'pk.mein' },
      { beforeGoto: (p) => p.route(/places\.googleapis\.com|api\.mapbox\.com/, own) },
    );
    await fakeWorker({
      'google.text': () => {
        proxied.push('google.text');
        return { places: [{ rating: 3.9, userRatingCount: 5 }] };
      },
    });
    // Startabfragen im Hintergrund abwarten, dann Zähler und „aus“-Zustand zurücksetzen
    await page.waitForLoadState('networkidle');
    direct.length = 0;
    proxied.length = 0;
    await page.evaluate(() => serverOff.clear());
    const r1 = await page.evaluate(() => googleServerText('Ichiran', 35.01, 135.76, 'rating'));
    assert.equal(r1.rating, 4.2);
    const mb = await page.evaluate(() =>
      mapboxCatQuery(35.66, 139.75, 1000, { t: '🏯 Sehenswürdigkeit' }),
    );
    assert.deepEqual(
      mb.map((x) => x.title),
      ['Tokyo Tower'],
    );
    assert.deepEqual(direct, ['google:MEIN-G', 'mapbox:pk.mein']);
    assert.deepEqual(proxied, []);
    // Eigener Schlüssel abgelehnt: ab dann über den Worker
    googleOk = false;
    // Hintergrundabfragen vom Start (andere Operationen → 501 der Attrappe) können den Dienst als „aus“
    // vermerkt haben; hier prüft der Test nur das Zurückfallen nach einem abgelehnten eigenen Schlüssel.
    await page.evaluate(() => serverOff.clear());
    assert.equal(
      (await page.evaluate(() => googleServerText('Ichiran', 35.01, 135.76, 'rating'))).rating,
      3.9,
    );
    assert.equal(
      (await page.evaluate(() => googleServerText('Ramen', 35.01, 135.76, 'rating'))).rating,
      3.9,
    );
    assert.deepEqual(direct, ['google:MEIN-G', 'mapbox:pk.mein', 'google:MEIN-G']);
    assert.deepEqual(proxied, ['google.text', 'google.text']);
    assert.deepEqual(errors, []);
  },
);

t(
  'Früher gespeicherte Schlüssel (OpenTripMap, Tripadvisor …) werden weiter direkt genutzt; blockt der Dienst, hilft der Worker',
  async () => {
    const cors = { 'access-control-allow-origin': '*' };
    const direct = [],
      proxied = [];
    // Schon ab dem Start beantwortet: Eine spät scheiternde Startabfrage würde den Dienst sonst wieder abschalten
    const otmRoute = (p) =>
      p.route(/api\.opentripmap\.com/, (r) => {
        direct.push(r.request().url());
        r.fulfill({
          contentType: 'application/json',
          headers: cors,
          body: JSON.stringify([
            {
              name: 'Nijo Castle',
              kinds: 'historic,castles',
              rate: 7,
              xid: 'N1',
              point: { lat: 35.0142, lon: 135.7481 },
            },
          ]),
        });
      });
    await open(
      { ...FIXTURE(), tp_otm_key_user: 'MEIN-OTM', tp_ta_key: 'MEIN-TA' },
      { beforeGoto: otmRoute },
    );
    // Tripadvisor lässt Abfragen aus dem Browser nicht zu (kein CORS-Header) → Worker
    await page.route(/api\.content\.tripadvisor\.com/, (r) => {
      direct.push(r.request().url());
      r.abort('failed');
    });
    await fakeWorker({
      'ta.search': (q) => {
        proxied.push('ta.search');
        return { data: [{ location_id: '9', name: q.get('q') }] };
      },
      'ta.details': () => {
        proxied.push('ta.details');
        return { rating: '4.0', num_reviews: '12' };
      },
    });
    const otm = await page.evaluate(() =>
      otmCatQuery(35.0, 135.76, 1000, { t: '🏯 Sehenswürdigkeit' }),
    );
    assert.deepEqual(
      otm.map((p) => p.title),
      ['Nijo Castle'],
    );
    assert.match(direct[0], /apikey=MEIN-OTM/);
    const r = await page.evaluate(() =>
      window.actSources.tripadvisor({
        title: 'Ichiran',
        type: '🍣 Restaurant',
        lat: 35.0,
        lng: 135.76,
      }),
    );
    assert.deepEqual(r, { stars: 4, count: 12, source: 'Tripadvisor', url: '' });
    assert.ok(direct.some((u) => /tripadvisor.*key=MEIN-TA/.test(u)));
    assert.deepEqual(proxied, ['ta.search', 'ta.details']);
    assert.deepEqual(errors, []);
  },
);

t('Einstellungen: eigene Schlüssel testen – gültig, ungültig, API nicht aktiviert', async () => {
  await open();
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await page.route(/places\.googleapis\.com/, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const k = r.request().headers()['x-goog-api-key'];
    if (k === 'GOOD')
      return r.fulfill({
        contentType: 'application/json',
        headers: cors,
        body: JSON.stringify({
          places: [{ displayName: { text: 'Tokyo Tower' }, rating: 4.4, userRatingCount: 9876 }],
        }),
      });
    return r.fulfill({
      status: 403,
      contentType: 'application/json',
      headers: cors,
      body: JSON.stringify({
        error: {
          message: 'Places API (New) has not been used in project 123 before or it is disabled.',
        },
      }),
    });
  });
  await page.route(/api\.mapbox\.com/, (r) =>
    r.fulfill({
      status: 401,
      contentType: 'application/json',
      headers: cors,
      body: JSON.stringify({ message: 'Not Authorized - Invalid Token' }),
    }),
  );
  await go('view-settings', 'Einstellungen');
  const result = (id) => page.locator(`#${id}-result`);
  const testBtn = (id) => page.locator(`#${id}`).locator('xpath=..').locator('.key-test');
  await page.click('[data-expand="set-p-keys"]');
  await page.fill('#key-google', 'GOOD');
  await testBtn('key-google').click();
  await page.waitForFunction(() =>
    /Funktioniert/.test(document.getElementById('key-google-result').textContent),
  );
  assert.match(
    await result('key-google').innerText(),
    /✓ Funktioniert – „Tokyo Tower“, 4,4 ★ \(9876 Bewertungen\)/,
  );
  await page.fill('#key-google', 'BAD');
  await testBtn('key-google').click();
  await page.waitForFunction(() =>
    /✗/.test(document.getElementById('key-google-result').textContent),
  );
  assert.match(await result('key-google').innerText(), /nicht aktiviert/);
  await page.fill('#key-mapbox', 'pk.bad');
  await testBtn('key-mapbox').click();
  await page.waitForFunction(() =>
    /✗/.test(document.getElementById('key-mapbox-result').textContent),
  );
  assert.match(await result('key-mapbox').innerText(), /Abgelehnt \(401\)/);
  // Leeres Feld: Hinweis statt Test; nichts wurde gespeichert
  await page.fill('#key-google', '');
  await testBtn('key-google').click();
  assert.match(await result('key-google').innerText(), /Worker/);
  assert.equal(await page.evaluate(() => localStorage.getItem('tp_google_key_user')), null);
  assert.deepEqual(errors, []);
});

t('Ohne Worker: keine Anfragen an OpenTripMap, Geoapify, Yelp, Mapbox, Google', async () => {
  await open();
  const calls = [];
  await page.route(
    /api\.opentripmap\.com|api\.geoapify\.com|api\.yelp\.com|api\.mapbox\.com|maps\.googleapis\.com|places\.googleapis\.com/,
    (r) => {
      calls.push(r.request().url());
      r.abort();
    },
  );
  await page.evaluate(async () => {
    const cat = { t: '🏯 Sehenswürdigkeit' };
    await otmCatQuery(35.6, 139.7, 1000, cat);
    await geoapifyCatQuery(35.6, 139.7, 1000, cat);
    await yelpCatQuery(35.6, 139.7, 1000, cat);
    await mapboxCatQuery(35.6, 139.7, 1000, cat);
    await fetchOpenTripMapPOIs(35.6, 139.7, 1000, 10);
    await fetchOpenTripMapDetails('W1');
  });
  assert.deepEqual(calls, []);
});

t(
  'Orte-Dienste über den Worker (/api/places) – nur eingerichtete Dienste, nie direkt',
  async () => {
    await open();
    const direct = [],
      proxied = [];
    await page.route(
      /api\.opentripmap\.com|api\.geoapify\.com|api\.yelp\.com|api\.mapbox\.com|maps\.googleapis\.com|places\.googleapis\.com/,
      (r) => {
        direct.push(r.request().url());
        r.abort();
      },
    );
    await page.route(/\/api\/places\?/, (r) => {
      const q = new URL(r.request().url()).searchParams,
        op = q.get('p');
      proxied.push(op);
      const json = (body) =>
        r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
      if (op === 'status')
        return json({
          otm: true,
          google: true,
          geoapify: false,
          yelp: false,
          mapbox: false,
          ta: false,
          mapillary: false,
        });
      if (op === 'otm.radius')
        return json([
          {
            name: 'Nijo Castle',
            kinds: 'historic,castles',
            rate: 7,
            xid: 'N1',
            point: { lat: 35.0142, lon: 135.7481 },
          },
        ]);
      if (op === 'google.text')
        return json({
          places: [
            {
              rating: 4.46,
              userRatingCount: 812,
              location: { latitude: 35.0101, longitude: 135.7601 },
              googleMapsUri: 'https://maps.google.com/?cid=1',
            },
          ],
        });
      if (op === 'google.nearby')
        return json({
          places: [
            {
              displayName: { text: 'Ichiran' },
              location: { latitude: 35.01, longitude: 135.76 },
              rating: 4.1,
              userRatingCount: 50,
              types: ['ramen_restaurant', 'restaurant'],
              photos: [{ name: 'places/abc/photos/def' }],
            },
          ],
        });
      return r.fulfill({
        status: 501,
        contentType: 'application/json',
        body: '{"error":"not configured"}',
      });
    });
    const out = await page.evaluate(async () => {
      serverProvP = null;
      serverOff.clear(); // Start-Abfrage traf den Testserver ohne Worker
      const cat = { t: '🏯 Sehenswürdigkeit' };
      const otm = await otmCatQuery(35.0, 135.76, 1000, cat);
      const geo = await geoapifyCatQuery(35.0, 135.76, 1000, cat);
      const rating = await googleRatingFor({
        title: 'Ichiran',
        topPlace: 'Kyoto',
        lat: 35.01,
        lng: 135.76,
      });
      const near = await googlePlacesRestoQuery(35.0, 135.76, 1000);
      return { otm: otm.map((p) => p.title), geo, rating, near };
    });
    assert.deepEqual(out.otm, ['Nijo Castle']);
    assert.deepEqual(out.geo, []);
    assert.deepEqual(out.rating, {
      stars: 4.5,
      count: 812,
      source: 'Google',
      url: 'https://maps.google.com/?cid=1',
    });
    assert.equal(out.near[0].title, 'Ichiran');
    assert.deepEqual(out.near[0].googleRating, { stars: 4.1, count: 50, source: 'Google' });
    assert.equal(out.near[0].photoName, 'places/abc/photos/def');
    assert.deepEqual(direct, []);
    // Status nur einmal; Geoapify ist dort nicht eingerichtet und wird gar nicht erst angefragt
    assert.deepEqual(proxied, ['status', 'otm.radius', 'google.text', 'google.nearby']);
    assert.deepEqual(errors, []);
  },
);

t(
  'Aktivitäten durchsuchen: findet Orte überall (Google, Wikipedia, OSM), Reiseland zuerst; Hinzufügen bei nächster Station',
  async () => {
    await open();
    const json = (r, body) =>
      r.fulfill({
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(body),
      });
    let googleCalls = 0;
    // Suchwort wird zusätzlich auf Japanisch gesucht (Godaido → 五大堂): erst so taucht der Godaidō am Risshaku-ji auf
    await page.route(/translate\.googleapis\.com.*tl=ja/, (r) =>
      json(r, [[['五大堂', 'Godaido', null, null, 3]], null, 'en']),
    );
    await fakeWorker({
      'google.text': () => ({ places: [] }),
      'google.photo': () => ({}),
      'google.search': (q) => {
        googleCalls++;
        assert.equal(q.get('region'), 'JP');
        assert.match(q.get('box'), /^[\d.,-]+$/);
        // Suche vor Ort zusätzlich in der Landessprache: liefert die Namen wie in Google Maps (立石寺 五大堂)
        if (q.get('q') === '五大堂' && q.get('lang') === 'ja')
          return {
            places: [
              {
                id: 'P1',
                displayName: { text: '立石寺 五大堂' },
                location: { latitude: 38.3125, longitude: 140.4387 },
                primaryType: 'buddhist_temple',
                types: ['buddhist_temple'],
              },
              {
                id: 'P2',
                displayName: { text: '五大堂' },
                location: { latitude: 38.3726, longitude: 141.0611 },
                primaryType: 'buddhist_temple',
                types: ['buddhist_temple'],
              },
            ],
          };
        assert.equal(q.get('lang'), null);
        if (q.get('q') === '五大堂')
          return {
            places: [
              {
                id: 'P1',
                displayName: { text: 'Godaidō (Pavilion of the Five Masters)' },
                location: { latitude: 38.3125, longitude: 140.4387 },
                formattedAddress: 'Yamadera, Yamagata, Japan',
                primaryType: 'buddhist_temple',
                types: ['buddhist_temple'],
              },
              {
                id: 'P2',
                displayName: { text: 'Godaidō' },
                location: { latitude: 38.3726, longitude: 141.0611 },
                formattedAddress: 'Matsushima',
                primaryType: 'buddhist_temple',
                types: ['buddhist_temple'],
              },
            ],
          };
        return {
          places: [
            {
              id: 'P2',
              displayName: { text: 'Godaidō' },
              location: { latitude: 38.3725, longitude: 141.0612 },
              formattedAddress: 'Matsushima, Miyagi, Japan',
              primaryType: 'buddhist_temple',
              types: ['buddhist_temple', 'tourist_attraction'],
            },
            {
              displayName: { text: 'Godaido Ramen' },
              location: { latitude: 35.69, longitude: 139.7 },
              formattedAddress: 'Shinjuku, Tokio',
              primaryType: 'ramen_restaurant',
              types: ['ramen_restaurant', 'restaurant'],
              rating: 4.26,
              userRatingCount: 80,
            },
            {
              displayName: { text: 'Miyagi' },
              location: { latitude: 38.3, longitude: 140.9 },
              primaryType: 'administrative_area_level_1',
              types: ['political'],
            },
          ],
        };
      },
    });
    // Derselbe Tempel in der englischen Wikipedia (wird zusammengeführt), Namensvetter im Ausland über OSM
    await page.route(/en\.wikipedia\.org\/w\/api\.php.*generator=search/, (r) =>
      json(r, {
        query: {
          pages: [
            {
              index: 1,
              title: 'Godaidō (Matsushima)',
              description: 'Buddhist temple in Japan',
              coordinates: [{ lat: 38.3727, lon: 141.061 }],
              pageprops: { wikibase_item: 'Q5576060' },
            },
            {
              index: 2,
              title: 'Matsushima, Miyagi',
              description: 'Town in Tōhoku, Japan',
              coordinates: [{ lat: 38.38, lon: 141.07 }],
            },
            {
              index: 3,
              title: 'Matsushima',
              description: 'Group of islands in Miyagi Prefecture, Japan',
              coordinates: [{ lat: 38.37, lon: 141.1 }],
            },
          ],
        },
      }),
    );
    await page.route(/ja\.wikipedia\.org\/w\/api\.php.*generator=search/, (r) =>
      json(r, {
        query: {
          pages: [
            {
              index: 1,
              title: '立石寺',
              description: '山形県山形市にある天台宗の寺院',
              coordinates: [{ lat: 38.3122, lon: 140.4375 }],
              pageprops: { wikibase_item: 'Q1191380' },
            },
          ],
        },
      }),
    );
    await page.route(/de\.wikipedia\.org\/w\/api\.php.*generator=search/, (r) =>
      json(r, { query: { pages: [] } }),
    );
    await page.route(/nominatim\.openstreetmap\.org\/search.*q=%E4%BA%94%E5%A4%A7%E5%A0%82/, (r) =>
      json(r, [
        // Namensvettern auf Japanisch: Nikkō weit von der Route, Daigo-ji nahe Kyoto (mit lesbarem Namen und Ort statt Straße)
        {
          name: '五大堂',
          lat: '36.75',
          lon: '139.50',
          class: 'amenity',
          type: 'place_of_worship',
          display_name: '五大堂, 中禅寺足尾線, 日光市, 栃木県, 日本',
          namedetails: { name: '五大堂' },
          address: {
            road: '中禅寺足尾線',
            city: 'Nikkō',
            state: 'Präfektur Tochigi',
            country_code: 'jp',
          },
        },
        {
          name: '五大堂',
          lat: '34.951',
          lon: '135.819',
          class: 'amenity',
          type: 'place_of_worship',
          display_name: '五大堂, 醍醐大津線, 伏見区, 京都市, 日本',
          namedetails: { name: '五大堂', 'name:en': 'Godai-dō (Daigo-ji)' },
          address: {
            road: '醍醐大津線',
            city: 'Kyōto',
            state: 'Präfektur Kyōto',
            country_code: 'jp',
          },
        },
      ]),
    );
    await page.route(/nominatim\.openstreetmap\.org\/search.*q=Godaido/, (r) =>
      json(r, [
        {
          name: 'Godaido Hall',
          lat: '25.03',
          lon: '121.56',
          class: 'amenity',
          type: 'place_of_worship',
          display_name: 'Godaido Hall, Taipei, Taiwan',
          address: { country_code: 'tw' },
        },
        {
          name: 'Godaido',
          lat: '38.2',
          lon: '140.8',
          class: 'place',
          type: 'village',
          display_name: 'Godaido, Miyagi, Japan',
          address: { country_code: 'jp' },
        },
      ]),
    );
    await go('view-activities', 'Aktivitäten');
    await page.fill('#actSearch', 'Godaido');
    await page.waitForFunction(
      () => document.querySelectorAll('#webResults .web-item').length === 7,
      null,
      { timeout: 8000 },
    );
    // Lesbar in Hell und Dunkel: Kartenhintergrund und Schrift aus dem Design, deutlicher Kontrast
    const lum = (c) => {
      const [r, g, b] = c
        .match(/\d+/g)
        .map(Number)
        .map((v) => v / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = async () =>
      page
        .locator('#webResults .web-title')
        .first()
        .evaluate((el) => [
          getComputedStyle(el).color,
          getComputedStyle(el.closest('.web-item')).backgroundColor,
        ]);
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => setTheme(t), theme);
      const [fg, bg] = await contrast();
      const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
      assert.ok((a + 0.05) / (b + 0.05) >= 7, `${theme}: ${fg} auf ${bg}`);
    }
    await page.evaluate(() => setTheme('light'));
    const items = await page.locator('#webResults .web-item').allInnerTexts();
    const titles = await page.locator('#webResults .web-title').allInnerTexts();
    // Nach Entfernung zur nächsten Station (Tokio/Kyoto/Osaka): 4,7 km, 8 km, 120 km, 301 km, 301 km, 325 km;
    // Städte/Inseln/Präfektur fehlen, Ausland zuletzt
    assert.deepEqual(titles, [
      'Godaido Ramen',
      'Godai-dō (Daigo-ji)',
      '五大堂',
      '立石寺',
      'Godaidō (Pavilion of the Five Masters)',
      'Godaidō',
      'Godaido Hall',
    ]);
    const item = (t) => items[titles.indexOf(t)];
    // Name vor Ort in eigener Zeile unter dem lesbaren Namen – wie in Google Maps
    assert.match(
      item('Godaidō (Pavilion of the Five Masters)'),
      /^Godaidō \(Pavilion of the Five Masters\)\n立石寺 五大堂\n/,
    );
    assert.match(item('Godaidō'), /^Godaidō\n五大堂\n/);
    assert.match(
      item('Godai-dō (Daigo-ji)'),
      /^Godai-dō \(Daigo-ji\)\n五大堂\n[\s\S]*Kyōto, Präfektur Kyōto/,
    );
    assert.doesNotMatch(item('Godai-dō (Daigo-ji)'), /醍醐大津線/);
    assert.match(item('五大堂'), /Nikkō, Präfektur Tochigi/);
    assert.match(item('Godaidō'), /Tagesausflug[\s\S]*km von Tokio[\s\S]*Google, Wikipedia \(en\)/);
    assert.match(item('Godaidō (Pavilion of the Five Masters)'), /Yamadera/);
    assert.match(item('Godaido Ramen'), /Restaurant[\s\S]*km von Tokio/);
    assert.match(item('Godaido Hall'), /OpenStreetMap/);
    // Tempel weit weg → Tagesausflug bei der nächsten Station, als Favorit gemerkt
    await page
      .locator('#webResults .web-item')
      .nth(titles.indexOf('Godaidō'))
      .locator('.web-add')
      .click();
    const temple = await page.evaluate(() =>
      acts.find((a) => a.found && /Godaid/.test(a.title) && !/Ramen/.test(a.title)),
    );
    assert.equal(temple.topPlace, 'Tokio');
    assert.equal(temple.type, '🏔️ Ausflug');
    assert.equal(temple.favorite, true);
    assert.equal(temple.wikidata, 'Q5576060');
    await page.waitForFunction(
      (i) =>
        /In deiner Liste/.test(
          document.querySelectorAll('#webResults .web-item')[i]?.innerText || '',
        ),
      titles.indexOf('Godaidō'),
    );
    // Restaurant in der Stadt → Restaurant mit Küche und Bewertung
    await page
      .locator('#webResults .web-item')
      .nth(titles.indexOf('Godaido Ramen'))
      .locator('.web-add')
      .click();
    const ramen = await page.evaluate(() => acts.find((a) => a.title === 'Godaido Ramen'));
    assert.equal(ramen.type, '🍣 Restaurant');
    assert.deepEqual(ramen.cuisine, ['Ramen']);
    assert.deepEqual(ramen.rating, { stars: 4.3, count: 80, source: 'Google' });
    // Eigene Treffer stehen oben, die Suche lief nur einmal
    assert.ok(
      (await page.locator('#activitiesList .act-card', { hasText: 'Godaido Ramen' }).count()) >= 1,
    );
    assert.equal(googleCalls, 3); // „Godaido“, „五大堂“ deutsch und japanisch – auch nach dem Neuzeichnen nicht öfter
    // Karte: zeigt den Ort unter dem Treffer, ein zweiter Tipp schließt sie
    const pav = () => page.locator('#webResults .web-item', { hasText: 'Pavilion' });
    await pav().locator('.web-map-btn').click();
    await page.waitForSelector('#webResults .web-map.leaflet-container');
    assert.equal(await page.locator('#webResults .web-map').count(), 1);
    assert.equal(await pav().locator('.web-map').count(), 1);
    const c = await page.evaluate(() => webMapInst.getCenter());
    assert.ok(Math.abs(c.lat - 38.3125) < 0.01 && Math.abs(c.lng - 140.4387) < 0.01);
    await pav().locator('.web-map-btn').click();
    assert.equal(await page.locator('#webResults .web-map').count(), 0);
    // Mit Standort (in Yamadera): Entfernung und Reihenfolge ab dem eigenen Standort
    await page.evaluate(() => {
      userLocation = { lat: 38.313, lng: 140.438 };
      renderWebSlot();
    });
    const t2 = await page.locator('#webResults .web-title').allInnerTexts();
    assert.deepEqual(t2.slice(0, 3), [
      'Godaidō (Pavilion of the Five Masters)',
      '立石寺',
      'Godaidō',
    ]);
    assert.match(await pav().innerText(), /\d+ m von dir · bei Tokio/);
    assert.equal(t2.at(-1), 'Godaido Hall');
    // Nach einem Neustart (Sitzungs-Cache leer) kommt Google aus dem Gerätespeicher – keine neue Abfrage
    await page.fill('#actSearch', '');
    await page.evaluate(() => webCache.clear());
    await page.fill('#actSearch', 'Godaido');
    await page.waitForFunction(
      () => document.querySelectorAll('#webResults .web-item').length >= 7,
      null,
      { timeout: 8000 },
    );
    assert.equal(googleCalls, 3);
    // Zu kurzes Suchwort: keine allgemeine Suche
    await page.fill('#actSearch', 'Go');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#webResults').count(), 0);
    assert.deepEqual(errors, []);
  },
);

t(
  'Akku: Dunkelmodus mit echtem Schwarz ohne Korn; Kartenkacheln einmal laden, dann aus dem Cache (alle Subdomains)',
  async () => {
    await open();
    await page.evaluate(() => setTheme('dark'));
    const bg = await page.evaluate(() => [
      getComputedStyle(document.body).backgroundColor,
      getComputedStyle(document.body, '::after').display,
    ]);
    assert.equal(bg[0], 'rgb(0, 0, 0)');
    assert.equal(bg[1], 'none');
    let hits = 0;
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64',
    );
    await page.route(/tile\.openstreetmap\.de\/5\/1\/2\.png/, (r) => {
      hits++;
      r.fulfill({
        contentType: 'image/png',
        headers: { 'access-control-allow-origin': '*' },
        body: png,
      });
    });
    const urls = await page.evaluate(async () => {
      await caches.delete('trip-planer-tiles');
      const a = await cachedTileUrl('https://a.tile.openstreetmap.de/5/1/2.png');
      const b = await cachedTileUrl('https://c.tile.openstreetmap.de/5/1/2.png');
      return [a, b, (await (await caches.open('trip-planer-tiles')).keys()).map((k) => k.url)];
    });
    assert.match(urls[0], /^blob:/);
    assert.match(urls[1], /^blob:/);
    assert.equal(hits, 1);
    assert.deepEqual(urls[2], ['https://tile.openstreetmap.de/5/1/2.png']);
    assert.deepEqual(errors, []);
  },
);

t(
  'Abgefangene Fehler landen im Protokoll; Bilder in Anzeigegröße (Wikimedia-Stufen, Google-Breite)',
  async () => {
    await open();
    const r = await page.evaluate(() => {
      try {
        JSON.parse('{kaputt');
      } catch (e) {
        softErr(e);
      }
      const log = appLogs.join('\n');
      const wm = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/X.jpg/640px-X.jpg';
      return {
        log,
        small: wmThumb(wm, 44),
        big: wmThumb(wm, 2000),
        neu: wmThumb(wm.replace('upload.', 'thumb.') + '?utm_source=x', 2000),
        dpr: devicePixelRatio,
        g: wmThumb('https://lh3.googleusercontent.com/places/ABC=s4800-w700', 44),
      };
    });
    assert.match(r.log, /WARN Abgefangen: SyntaxError/);
    // 44 CSS-px × Pixeldichte → kleinste passende Stufe; nie größer als das gespeicherte Bild
    assert.equal(
      r.small,
      `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/X.jpg/${44 * r.dpr <= 120 ? 120 : 250}px-X.jpg`,
    );
    assert.equal(
      r.big,
      'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/X.jpg/500px-X.jpg',
    );
    assert.equal(
      r.neu,
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/X.jpg/500px-X.jpg',
      'neue Vorschau-Adresse von Wikimedia',
    );
    assert.match(r.g, /^https:\/\/lh3\.googleusercontent\.com\/places\/ABC=w(120|250)$/);
    // Fehler-Toasts gibt es dafür nicht
    assert.equal(await page.locator('#toast.show').count(), 0);
    assert.deepEqual(errors, []);
  },
);

t(
  'Kein Inline-JavaScript: keine on…-Attribute im DOM; data-click & Co. funktionieren (Dialog schließen, Enter-Taste)',
  async () => {
    await open();
    for (const [v, ti] of [
      ['view-places', ''],
      ['view-activities', 'Aktivitäten'],
      ['view-dayplan', 'Tagesplan'],
      ['view-budget', 'Reisekosten'],
      ['view-settings', 'Einstellungen'],
      ['view-home', 'Start'],
    ])
      await go(v, ti);
    const inline = await page.evaluate(() =>
      [...document.querySelectorAll('*')].flatMap((el) =>
        [...el.attributes]
          .filter((a) => /^on/i.test(a.name))
          .map((a) => `${el.tagName}[${a.name}]`),
      ),
    );
    assert.deepEqual(inline, []);
    // Dialog über data-click öffnen und schließen
    await go('view-places', '');
    await page.evaluate(() => showDialog('modal-place'));
    assert.equal(await page.evaluate(() => document.getElementById('modal-place').open), true);
    await page.locator('#modal-place [data-click="closeDialog(this)"]').first().click();
    assert.equal(await page.evaluate(() => document.getElementById('modal-place').open), false);
    // Startseiten-Kachel per Tastatur (data-enter-space)
    await go('view-home', 'Start');
    await page.locator('#homeStats .stat-card').first().focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() =>
      document.getElementById('view-places').classList.contains('active'),
    );
    // Ungültiger Ausdruck wird nicht ausgeführt, nur protokolliert
    await page.evaluate(() => runDataHandler('alert(1)+1', document.body, null));
    assert.match(await page.evaluate(() => appLogs.join('\n')), /data-Handler/);
    assert.deepEqual(errors, []);
  },
);

t('Strenge CSP aus _headers: App startet, Ansichten und Dialoge ohne Verstoß', async () => {
  const csp = fs
    .readFileSync(path.join(ROOT, '_headers'), 'utf8')
    .match(/Content-Security-Policy: (.+)/)[1]
    .replace(/; upgrade-insecure-requests/, ''); // Test-Server läuft über http
  assert.match(csp, /script-src 'self'(?![^;]*'unsafe-inline')/);
  ctx = await browser.newContext({
    serviceWorkers: 'block',
    viewport: { width: 390, height: 844 },
    locale: 'de-DE',
  });
  page = await ctx.newPage();
  errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  // Alle eigenen Seiten mit der echten CSP ausliefern
  await page.route(/127\.0\.0\.1.*\.html/, async (r) => {
    const res = await r.fetch();
    await r.fulfill({
      response: res,
      headers: { ...res.headers(), 'content-security-policy': csp },
    });
  });
  await page.addInitScript((s) => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) =>
      window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`),
    );
    if (!localStorage.getItem('__seeded')) {
      localStorage.setItem('__seeded', '1');
      Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, v));
      sessionStorage.setItem('tp_crawled_session', '1');
    }
  }, FIXTURE());
  await page.goto(base + 'index.html');
  await page.waitForFunction(
    () => typeof switchView === 'function' && document.documentElement.classList.contains('booted'),
  );
  for (const [v, ti] of [
    ['view-places', ''],
    ['view-activities', 'Aktivitäten'],
    ['view-dayplan', 'Tagesplan'],
    ['view-budget', 'Reisekosten'],
    ['view-map', 'Karte'],
    ['view-settings', 'Einstellungen'],
    ['view-home', 'Start'],
  ])
    await go(v, ti);
  await page.evaluate(() => showDialog('modal-place'));
  await page.locator('#modal-place [data-click="closeDialog(this)"]').first().click();
  assert.equal(await page.evaluate(() => document.getElementById('modal-place').open), false);
  assert.deepEqual(
    await page.evaluate(() =>
      window.__csp.filter((v) => !/^(img-src|connect-src|font-src|style-src-elem) https?:/.test(v)),
    ),
    [],
  );
  await page.goto(base + 'datenschutz.html');
  assert.ok(
    ['light', 'dark'].includes(await page.evaluate(() => document.documentElement.dataset.theme)),
  );
  assert.deepEqual(await page.evaluate(() => window.__csp), []);
  assert.deepEqual(errors, []);
});

t(
  'Wikipedia, OSM-Suche und Übersetzung laufen über den eigenen Worker (/api/proxy); ohne Worker direkt',
  async () => {
    await open();
    const via = [],
      direct = [];
    await page.route(/\/api\/proxy\?/, (r) => {
      const u = new URL(r.request().url()).searchParams.get('u');
      via.push(u);
      r.fulfill({
        contentType: 'application/json',
        body: /nominatim/.test(u)
          ? '[]'
          : /translate/.test(u)
            ? '[[["Hallo","こんにちは"]]]'
            : '{"query":{"pages":[]}}',
      });
    });
    await page.route(
      /(wikipedia\.org|nominatim\.openstreetmap\.org|translate\.googleapis\.com)\//,
      (r) => {
        direct.push(r.request().url());
        r.fulfill({ contentType: 'application/json', body: '{}' });
      },
    );
    await page.evaluate(async () => {
      proxyOff = false;
      await fetchWikiJson(
        'https://de.wikipedia.org/w/api.php?action=query&titles=Tokio&format=json',
      );
      await nominatimFetch('https://nominatim.openstreetmap.org/search?format=json&q=Kyoto');
      await fetchWithTimeout(
        'https://translate.googleapis.com/translate_a/single?client=gtx&sl=ja&tl=de&dt=t&q=x',
      );
    });
    assert.equal(via.length, 3);
    assert.match(
      via[0],
      /^https:\/\/de\.wikipedia\.org\/w\/api\.php\?action=query&titles=Tokio&format=json&origin=\*$/,
    );
    assert.match(via[1], /nominatim\.openstreetmap\.org\/search/);
    assert.deepEqual(direct, []);
    // Andere Adressen nie über den Worker
    await page.evaluate(() =>
      fetchWithTimeout('https://api.open-meteo.com/v1/forecast?x=1').catch(() => {}),
    );
    assert.equal(via.length, 3);
    // Worker ohne Weiterleitung (404): direkt, und für die Sitzung nicht mehr über den Worker
    await page.unroute(/\/api\/proxy\?/);
    await page.route(/\/api\/proxy\?/, (r) => {
      via.push('404');
      r.fulfill({ status: 404, body: 'nicht gefunden' });
    });
    await page.evaluate(async () => {
      await fetchWikiJson(
        'https://en.wikipedia.org/w/api.php?action=query&titles=Osaka&format=json',
      );
      await fetchWikiJson(
        'https://en.wikipedia.org/w/api.php?action=query&titles=Nara&format=json',
      );
    });
    assert.equal(via.filter((x) => x === '404').length, 1);
    assert.equal(direct.length, 2);
    assert.deepEqual(errors, []);
  },
);

t(
  'Aktivitäten: Stationen in Reise-Reihenfolge – Standort, aktuelle, folgende, zuletzt die besuchten',
  async () => {
    // Vor der Reise: wie die Route
    await open();
    await go('view-activities', 'Aktivitäten');
    const chips = () =>
      page
        .locator('#activityFilters .chip:not(.chip-search)')
        .evaluateAll((els) => els.map((e) => e.dataset.city || e.textContent.trim()));
    assert.deepEqual(await chips(), ['Mein Standort', 'Tokio', 'Kyoto', 'Osaka']);
    // Unterwegs in Kyoto (Tokio liegt hinter uns): Kyoto, Osaka, dann Tokio
    await open({ ...FIXTURE(), tp_start: day(-5) });
    await go('view-activities', 'Aktivitäten');
    assert.equal(await page.evaluate(() => currentStationCity()), 'Kyoto');
    assert.deepEqual(await chips(), ['Mein Standort', 'Kyoto', 'Osaka', 'Tokio']);
    assert.deepEqual(errors, []);
  },
);

t(
  'Aktivitätskarte: kein „Bearbeiten“; selbst hinzugefügte lassen sich löschen (mit Rückgängig), gefundene nicht',
  async () => {
    const seed = FIXTURE();
    seed.tp_acts = JSON.stringify([
      ...JSON.parse(seed.tp_acts),
      {
        id: 41,
        topPlace: 'Tokio',
        type: '🏯 Sehenswürdigkeit',
        title: 'Eigener Fund',
        desc: 'x',
        lat: 35.7,
        lng: 139.7,
        favorite: true,
        found: true,
      },
      {
        id: 42,
        topPlace: 'Tokio',
        type: '🏯 Sehenswürdigkeit',
        title: 'Von Hand',
        desc: 'x',
        lat: 35.71,
        lng: 139.71,
        manual: true,
      },
    ]);
    await open(seed);
    await go('view-activities', 'Aktivitäten');
    await page.evaluate(() => {
      setFilter('Tokio');
      renderActs();
    });
    const card = (t) => page.locator('#activitiesList .act-card', { hasText: t });
    assert.equal(await page.locator('#activitiesList .act-menu-edit').count(), 0);
    assert.equal(await card('Senso-ji').locator('.act-menu-del').count(), 0);
    assert.equal(await card('Von Hand').locator('.act-menu-del').count(), 1);
    await card('Eigener Fund').locator('.act-more summary').click();
    await card('Eigener Fund').locator('.act-menu-del').click();
    assert.equal(await page.evaluate(() => acts.some((a) => a.id === 41)), false);
    await page.getByRole('button', { name: 'Rückgängig' }).click();
    assert.equal(await page.evaluate(() => acts.some((a) => a.id === 41)), true);
    assert.deepEqual(errors, []);
  },
);

t('Restaurants zeigen die Küche (Ramen, Yakiniku …) und lassen sich danach filtern', async () => {
  const seed = FIXTURE();
  const R = (id, title, extra = {}) => ({
    id,
    topPlace: 'Tokio',
    type: '🍣 Restaurant',
    title,
    desc: 'x',
    lat: 35.69 + id / 1e4,
    lng: 139.7,
    favorite: false,
    day: '',
    dayOrder: 0,
    time: '',
    ...extra,
  });
  seed.tp_acts = JSON.stringify([
    R(31, '焼肉トラジ'),
    R(32, 'Nakajima', { desc: 'Restaurant · Sushi · Shinjuku, Tokio' }),
    R(33, 'Ichiran Ramen'),
    R(34, 'Kleines Lokal'),
    R(35, 'Tsukiji Itadori', { cuisine: ['Fisch & Meeresfrüchte'] }),
  ]);
  await open(seed);
  // Gespeicherte ohne Küche: aus Namen bzw. Kurzinfo nachgetragen
  assert.deepEqual(
    await page.evaluate(() => Object.fromEntries(acts.map((a) => [a.id, a.cuisine || null]))),
    { 31: ['Yakiniku'], 32: ['Sushi'], 33: ['Ramen'], 34: null, 35: ['Fisch & Meeresfrüchte'] },
  );
  await go('view-activities', 'Aktivitäten');
  await page.click('#typeFilters [data-type="🍣 Restaurant"]');
  const card = (t) =>
    page.locator('.act-card', { has: page.locator('.act-title', { hasText: t }) });
  assert.equal((await card('Ichiran Ramen').locator('.act-cuisine').innerText()).trim(), 'Ramen');
  assert.equal(await card('Kleines Lokal').locator('.act-cuisine').count(), 0);
  // Küchen-Filter: nur bei Restaurants, mit den vorhandenen Küchen
  const chips = await page.locator('#cuisineFilters .chip').allInnerTexts();
  assert.equal(chips[0], 'Alle Küchen');
  assert.ok(
    ['Ramen', 'Sushi', 'Yakiniku'].every((c) => chips.some((x) => x.startsWith(c))),
    chips.join('|'),
  );
  await page.click('#cuisineFilters [data-cuisine="Yakiniku"]');
  assert.deepEqual(await page.locator('#activitiesList .act-title').allInnerTexts(), [
    '焼肉トラジ',
  ]);
  await page.click('#cuisineFilters [data-cuisine=""]');
  assert.ok((await page.locator('#activitiesList .act-title').count()) >= 5);
  await page.click('#typeFilters [data-type="🏯 Sehenswürdigkeit"]');
  assert.equal(await page.locator('#cuisineFilters').isHidden(), true);
  // Freie Quelle OpenStreetMap: Küche aus dem cuisine-Tag
  await page.route(/overpass[^/]*\/api\/interpreter/, (r) =>
    r.fulfill({
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        elements: [
          {
            type: 'node',
            lat: 35.69,
            lon: 139.7,
            tags: {
              amenity: 'restaurant',
              name: '鳥貴族',
              'name:en': 'Torikizoku',
              cuisine: 'yakitori;japanese',
            },
          },
          {
            type: 'way',
            center: { lat: 35.691, lon: 139.701 },
            tags: { amenity: 'fast_food', name: '松屋', cuisine: 'beef_bowl' },
          },
        ],
      }),
    }),
  );
  const osm = await page.evaluate(async () =>
    (await osmRestoQuery(35.69, 139.7, 2000)).map((p) => [
      p.title,
      cuisineOf(p.categories, p.title),
    ]),
  );
  assert.deepEqual(osm, [
    ['Torikizoku', ['Yakitori', 'Japanische Küche']],
    ['松屋', ['Donburi', 'Schnellimbiss']],
  ]);
  assert.deepEqual(errors, []);
});

t(
  'Dämme sind keine Sehenswürdigkeiten: gespeicherte verschwinden, gemerkte und „Dam Square“ bleiben',
  async () => {
    const seed = FIXTURE();
    const A = (id, title, extra = {}) => ({
      id,
      topPlace: 'Tokio',
      type: '🏯 Sehenswürdigkeit',
      title,
      desc: 'x',
      lat: 35.7,
      lng: 139.7,
      favorite: false,
      day: '',
      dayOrder: 0,
      time: '',
      ...extra,
    });
    seed.tp_acts = JSON.stringify([
      A(21, 'Ginzangawa Dam'),
      A(22, 'Shintsuruko Dam'),
      A(23, 'Kurobe Dam', { favorite: true }),
      A(24, '黒部ダム'),
      A(25, 'Dam Square'),
      A(26, 'Senso-ji Tempel'),
    ]);
    await open(seed);
    const titles = await page.evaluate(() => acts.map((a) => a.title).sort());
    assert.deepEqual(titles, ['Dam Square', 'Kurobe Dam', 'Senso-ji Tempel']);
    assert.deepEqual(
      await page.evaluate(() =>
        [
          'Ginzangawa Dam',
          'Hoover Dam (Colorado)',
          'Möhne-Talsperre',
          'Dam Square',
          'Amsterdam',
        ].map((t) => DAM_TITLE_RE.test(t)),
      ),
      [true, true, true, false, false],
    );
    assert.deepEqual(errors, []);
  },
);

t(
  'Android: Biometrie-Plugin wird nur einmal registriert (keine „already registered“-Warnung)',
  async () => {
    await open();
    const n = await page.evaluate(async () => {
      let calls = 0;
      window.Capacitor = {
        isNativePlatform: () => true,
        registerPlugin: () => {
          calls++;
          return { isAvailable: async () => ({ available: true }) };
        },
      };
      await tripVault.bioAvailable();
      await tripVault.bioAvailable();
      await tripVault.bioEnabled();
      await tripVault.bioAvailable();
      return calls;
    });
    assert.ok(n <= 1, `registerPlugin ${n}x aufgerufen`);
  },
);

t(
  'Android-Update: Download zeigt Fortschrittsbalken mit Prozent und MB, verschwindet danach',
  async () => {
    await open();
    await page.evaluate(() => {
      let cb = null,
        done = null;
      window.__finish = () => done();
      window.__emit = (l, t) => cb({ loaded: l, total: t });
      window.Capacitor = {
        isNativePlatform: () => true,
        registerPlugin: () => ({
          addListener: async (ev, f) => {
            cb = f;
            return {
              remove() {
                cb = null;
              },
            };
          },
        }),
        nativePromise: () =>
          new Promise((r) => {
            done = r;
          }),
      };
      installApkUpdate('v999', 'https://example.org/app.apk');
    });
    const box = page.locator('#updateProgress');
    await box.waitFor();
    assert.match(await box.innerText(), /Lade Version v999 herunter/);
    assert.equal(
      await box
        .locator('.update-progress-bar')
        .evaluate((b) => b.classList.contains('is-indeterminate')),
      true,
      'ohne Angaben unbestimmt',
    );
    await page.waitForFunction(() => typeof window.__emit === 'function');
    await page.evaluate(() => window.__emit(5 * 1048576, 20 * 1048576));
    assert.match(await box.innerText(), /25 %/);
    assert.match(await box.innerText(), /5,0 MB von 20,0 MB/);
    assert.equal(await box.locator('.update-progress-bar').getAttribute('aria-valuenow'), '25');
    await page.evaluate(() => window.__finish());
    await page.waitForFunction(() =>
      /Download fertig/.test(document.getElementById('updateProgress')?.innerText || ''),
    );
    await box.waitFor({ state: 'detached', timeout: 3000 });
    assert.deepEqual(errors, []);
  },
);

t('Web-Update: wird automatisch übernommen – nur während einer Eingabe wartet es', async () => {
  await open();
  const r = await page.evaluate(async () => {
    const sent = [];
    const reg = { waiting: { postMessage: (m) => sent.push(m.type) } };
    showUpdateToast(reg);
    const direct = sent.length;
    sent.length = 0;
    const inp = document.createElement('input');
    document.body.appendChild(inp);
    inp.focus();
    showUpdateToast(reg);
    const whileTyping = sent.length;
    inp.blur();
    inp.remove();
    await new Promise((r) => setTimeout(r, 2300));
    return {
      direct,
      whileTyping,
      after: sent.length,
      from: localStorage.getItem('pendingUpdateFrom'),
    };
  });
  assert.deepEqual(r, {
    direct: 1,
    whileTyping: 0,
    after: 1,
    from: await page.evaluate(() => self.APP_VERSION),
  });
  await page.evaluate(() => localStorage.removeItem('pendingUpdateFrom'));
  assert.deepEqual(errors, []);
});

t('Web-Update: Fortschritt mit verbleibender Zeit, danach „bereit“ und Anwenden-Zeit', async () => {
  await open();
  await page.evaluate(() => {
    window.__webUpdate.start();
    window.__webUpdate.update({ done: 0, total: 70, startedAt: Date.now() - 1000 });
  });
  const box = page.locator('#webUpdateProgress');
  await box.waitFor();
  await page.evaluate(() =>
    window.__webUpdate.update({ done: 35, total: 70, startedAt: Date.now() - 20000 }),
  );
  assert.match(await box.innerText(), /50 %/);
  assert.match(await box.innerText(), /Noch ca\. 20 Sek\. · 35 von 70 Dateien/);
  await page.evaluate(() => window.__webUpdate.ready());
  assert.match(await box.innerText(), /Update bereit/);
  await page.evaluate(() => window.__webUpdate.apply());
  await page.waitForFunction(() =>
    /Neustart in/.test(document.getElementById('webUpdateProgress')?.innerText || ''),
  );
  // „Später“ schließt den Balken
  await box.locator('.update-progress-later').click();
  await box.waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});

t(
  'Start: Oberfläche erst nach dem ersten Aufbau sichtbar (kein sichtbares Zurechtrücken)',
  async () => {
    await open();
    await page.waitForFunction(() => document.documentElement.classList.contains('booted'), null, {
      timeout: 3000,
    });
    assert.equal(
      await page.evaluate(() => document.documentElement.classList.contains('booting')),
      false,
    );
    await page.waitForFunction(() => getComputedStyle(document.body).opacity === '1', null, {
      timeout: 2000,
    });
    // Hintergrund passt schon vorher zum Design
    assert.equal(
      await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor),
      'rgb(238, 240, 243)',
    );
    assert.deepEqual(errors, []);
  },
);

t(
  'Stationen: KI-Unterkunftsvorschlag ist kein Hotel; alte Vorschläge ohne Beleg werden zum Hinweis',
  async () => {
    const seed = FIXTURE();
    const pl = JSON.parse(seed.tp_places);
    pl[2].hotel = 'Business-Hotel nahe Bahnhof';
    pl[2].hotelLat = null;
    pl[2].hotelLng = null; // früherer KI-Vorschlag
    pl[1].hotel = 'Mein Ryokan';
    pl[1].hotelLat = null;
    pl[1].hotelLng = null;
    pl[1].hotelByUser = true; // selbst eingetragen
    seed.tp_places = JSON.stringify(pl);
    await open(seed);
    await page.waitForFunction(() => localStorage.getItem('tp_stayfix_v1') === '1', null, {
      timeout: 8000,
    });
    const st = await page.evaluate(() => places.map((p) => [p.name, p.hotel, p.stayHint || '']));
    assert.deepEqual(st, [
      ['Tokio', 'Hotel Gracery', ''],
      ['Kyoto', 'Mein Ryokan', ''],
      ['Osaka', '', 'Business-Hotel nahe Bahnhof'],
    ]);
    await go('view-places', 'Stationen');
    assert.equal(
      await page.getAttribute(`#hi-3`, 'placeholder'),
      'z. B. Business-Hotel nahe Bahnhof',
    );
    // Eintragen markiert als eigenes Hotel
    await page.evaluate(() => saveHotel(3, 'Cross Hotel'));
    assert.equal(await page.evaluate(() => places[2].hotelByUser), true);
    assert.deepEqual(errors, []);
  },
);

t('Stationen: Hotel in einem anderen Ort benennt die Station nach dem Ort des Hotels', async () => {
  await open();
  const cors = { 'access-control-allow-origin': '*' };
  const json = (r, body) =>
    r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
  await page.route(/nominatim\.openstreetmap\.org\/(search|reverse)/, (r) => {
    const u = new URL(r.request().url()),
      q = u.searchParams.get('q') || '';
    if (/reverse/.test(u.pathname))
      return json(r, {
        address:
          +u.searchParams.get('lon') > 135.82
            ? { city: 'Ōtsu', state: 'Shiga' }
            : { city: 'Kyoto' },
      });
    if (/Biwako/.test(q) && !/Kyoto/.test(q)) return json(r, [{ lat: '35.0045', lon: '135.9500' }]); // nur ohne Stationsname gefunden
    if (/Gion/.test(q)) return json(r, [{ lat: '35.0037', lon: '135.7788' }]);
    if (/^Ōtsu/.test(q)) return json(r, [{ lat: '35.0000', lon: '135.9600', addresstype: 'city' }]);
    return json(r, []);
  });
  // Hotel in der Stadt selbst: Station bleibt
  await page.evaluate(() => saveHotel(2, 'Gion Hotel'));
  assert.equal(await page.evaluate(() => places[1].name), 'Kyoto');
  // Hotel in Ōtsu: Station heißt jetzt Ōtsu, liegt dort, Aktivitäten und Tagesplan ziehen mit
  const before = await page.evaluate(
    () => acts.filter((a) => a.topPlace === 'Kyoto' && (a.day || a.favorite)).length,
  );
  await page.evaluate(() => saveHotel(2, 'Biwako Hotel'));
  const st = await page.evaluate(() => ({
    name: places[1].name,
    lat: places[1].lat,
    hotelLat: places[1].hotelLat,
    kyoto: acts.filter((a) => a.topPlace === 'Kyoto').length,
    otsu: acts.filter((a) => a.topPlace === 'Ōtsu' && (a.day || a.favorite) && a.title !== 'Kyoto')
      .length,
  }));
  assert.deepEqual(st, { name: 'Ōtsu', lat: 35, hotelLat: 35.0045, kyoto: 0, otsu: before });
  // Das ursprüngliche Ziel (≈ 17 km entfernt) ist jetzt ein Tagesausflug von Ōtsu aus
  const trip = await page.evaluate(() =>
    acts
      .filter((a) => a.title === 'Kyoto')
      .map((a) => [a.topPlace, a.type === TRIP_TYPE, a.lat, a.favorite]),
  );
  assert.deepEqual(trip, [['Ōtsu', true, 35.0116, true]]);
  assert.match(
    await page.locator('#toast').innerText(),
    /„Kyoto“ heißt jetzt „Ōtsu“.*Kyoto ist jetzt ein Tagesausflug/,
  );
  // Rückgängig: alter Name und Mittelpunkt, danach keine automatische Änderung mehr
  await page.locator('#toast .toast-action').click();
  assert.deepEqual(
    await page.evaluate(() => [
      places[1].name,
      places[1].nameFixed,
      acts.some((a) => a.topPlace === 'Ōtsu'),
      acts.some((a) => a.title === 'Kyoto'),
    ]),
    ['Kyoto', true, false, false],
  );
  await page.evaluate(() => {
    places[1].hotel = '';
    return saveHotel(2, 'Biwako Hotel');
  });
  assert.equal(await page.evaluate(() => places[1].name), 'Kyoto');
  assert.deepEqual(errors, []);
});

t('Aktivitäten: Umkreis der Station zählt auch rund um das Hotel (große Gemeinden)', async () => {
  await open();
  const r = await page.evaluate(() => {
    const st = places[1]; // Kyoto 35.0116/135.7681
    const far = { topPlace: 'Kyoto', type: '🏯 Sehenswürdigkeit', lat: 35.19, lng: 135.8 }; // ≈ 20 km nördlich
    const before = actTooFar(far);
    st.hotelLat = 35.17;
    st.hotelLng = 135.79; // Hotel dort oben
    return [before, actTooFar(far), Math.round(stationKm(st, far.lat, far.lng))];
  });
  assert.deepEqual(r, [true, false, 2]);
  assert.deepEqual(errors, []);
});

t(
  'Aktivitäten: „Weitere laden“ sucht ohne Umkreisgrenze, wenn im Umkreis nichts Neues kommt – nur auf Wunsch',
  async () => {
    await open();
    const cors = { 'access-control-allow-origin': '*' };
    const json = (r, body) =>
      r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    const geo = [];
    await page.route(/wikivoyage\.org|wikipedia\.org/, (r) => {
      const u = decodeURIComponent(r.request().url());
      if (/list=geosearch/.test(u)) {
        geo.push(u);
        return json(r, {
          query: {
            geosearch: [
              { title: 'Enryaku-ji Temple', lat: 35.2, lon: 135.8, type: 'landmark' }, // ≈ 21 km nördlich
              { title: 'Hikone Castle', lat: 35.276, lon: 136.252, type: 'landmark' },
            ],
          },
        });
      } // ≈ 52 km
      return json(r, { query: { geosearch: [], pages: [] }, parse: { wikitext: '' } });
    });
    const S = '🏯 Sehenswürdigkeit';
    const titles = () =>
      page.evaluate(() =>
        acts
          .filter((a) => a.topPlace === 'Kyoto' && a.type === '🏯 Sehenswürdigkeit' && !a.favorite)
          .map((a) => [a.title, !!a.wide]),
      );
    await page.evaluate(() => {
      acts = acts.filter(
        (a) => !(a.topPlace === 'Kyoto' && a.type === '🏯 Sehenswürdigkeit' && !a.favorite),
      );
    });
    // Ohne Wunsch (Hintergrund): nichts außerhalb des Umkreises, keine Ring-Abfragen
    assert.equal(await page.evaluate((s) => loadMoreActs('Kyoto', true, s), S), 0);
    assert.deepEqual(await titles(), []);
    assert.ok(geo.every((u) => /gscoord=35\.0/.test(u)));
    // Auf Wunsch: weiter entfernt, nächste zuerst
    const n = await page.evaluate((s) => loadMoreActs('Kyoto', true, s, true), S);
    assert.ok(n >= 1);
    assert.deepEqual((await titles())[0], ['Enryaku-ji Temple', true]);
    assert.ok(
      geo.some((u) => /gscoord=35\.1/.test(u)),
      'Ring-Abfrage im Norden',
    );
    // Bleibt beim Aufräumen erhalten
    await page.evaluate(() => refreshFarActs(['Kyoto']));
    assert.ok((await titles()).some((t) => t[0] === 'Enryaku-ji Temple'));
    assert.deepEqual(errors, []);
  },
);

t('Aktivitäten: Feste nur, wenn sie in den Aufenthalt an der Station fallen', async () => {
  await open();
  const cors = { 'access-control-allow-origin': '*' };
  await page.route(/wikipedia\.org/, (r) => {
    const u = decodeURIComponent(r.request().url());
    const extract = /Gion Matsuri/.test(u)
      ? 'The Gion Matsuri takes place annually during the month of July.'
      : 'A local event.';
    r.fulfill({
      contentType: 'application/json',
      headers: cors,
      body: JSON.stringify({ query: { pages: { 1: { extract } } } }),
    });
  });
  // Datumserkennung
  const w = await page.evaluate(() => [
    festWhen('Am 10. Februar steigen Papierballons auf.'),
    festWhen('Held on August 2–4 each year.'),
    festWhen('Visitors may come.'),
    festWhen('毎年2月10日'),
  ]);
  assert.deepEqual(w[0], { d: ['02-10'], m: [2] });
  assert.deepEqual(w[1], { d: ['08-02', '08-03', '08-04'], m: [8] });
  assert.equal(w[2], null);
  assert.deepEqual(w[3], { d: ['02-10'], m: [2] });
  // Kyoto-Aufenthalt: ein Tag darin, einer weit außerhalb
  const r = await page.evaluate(() => {
    const st = stayRange('Kyoto'),
      t = parseISODate(st.from);
    const de = (d) => `${d.getDate()}. ${d.toLocaleDateString('de-DE', { month: 'long' })}`;
    const out = new Date(t.getFullYear(), t.getMonth() + 6, 15);
    const mk = (id, title, desc, extra = {}) => ({
      id,
      topPlace: 'Kyoto',
      type: '🏯 Sehenswürdigkeit',
      title,
      desc,
      lat: 35.01,
      lng: 135.77,
      ...extra,
    });
    acts.push(
      mk(9101, 'Lantern Festival', `Jedes Jahr am ${de(t)} leuchten Laternen.`),
      mk(9102, 'Paper Balloon Festival', `Am ${de(out)} steigen Ballons auf.`),
      mk(9103, 'Gion Matsuri', 'Großes Fest.'),
      mk(9104, 'Fire Festival', `Am ${de(out)}.`, { favorite: true }),
      mk(9105, 'Kyoto Tower', 'Turm.'),
    );
    return st.from <= st.to;
  });
  assert.ok(r);
  await page.evaluate(() => pruneFestActs());
  const left = await page.evaluate(() =>
    acts.filter((a) => a.id > 9100 && a.id < 9200).map((a) => a.title),
  );
  // Im Zeitraum bleibt; außerhalb fliegt raus (Favorit bleibt); Gion (Juli) nur, wenn der Aufenthalt in den Juli fällt
  const july = await page.evaluate(() => {
    const s = stayRange('Kyoto');
    return festInStay('Kyoto', { d: [], m: [7] });
  });
  assert.deepEqual(left, [
    'Lantern Festival',
    ...(july ? ['Gion Matsuri'] : []),
    'Fire Festival',
    'Kyoto Tower',
  ]);
  assert.match(
    await page.evaluate(() => festLabel(acts.find((a) => a.id === 9101))),
    /^Fest am \d+\. /,
  );
  assert.deepEqual(errors, []);
});

t(
  'Sehenswürdigkeiten: Wikivoyage-Stadtseite liefert „See“-Einträge, ohne Koordinaten über Wikipedia',
  async () => {
    await open();
    const cors = { 'access-control-allow-origin': '*' };
    const json = (r, body) =>
      r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    await page.route(/wikivoyage\.org|wikipedia\.org/, (r) => {
      const u = decodeURIComponent(r.request().url());
      if (/en\.wikivoyage.*action=parse/.test(u))
        return json(r, {
          parse: {
            wikitext:
              '== See ==\n* {{see | name=Kinkaku-ji | lat=35.0394 | long=135.7292 | content=The Golden Pavilion.}}\n* {{see | name=Kiyomizu-dera | content=Wooden stage temple.}}\n== Eat ==\n* {{eat | name=Noodle Shop | lat=35.01 | long=135.76}}',
          },
        });
      if (/en\.wikipedia.*prop=coordinates/.test(u))
        return json(r, {
          query: {
            pages: [
              {
                title: 'Kiyomizu-dera',
                coordinates: [{ lat: 34.9949, lon: 135.785 }],
                extract: 'Kiyomizu-dera is a Buddhist temple.',
              },
            ],
          },
        });
      return json(r, { query: { geosearch: [], pages: [] }, parse: { wikitext: '' } });
    });
    const titles = await page.evaluate(async () => {
      acts = acts.filter((a) => a.topPlace !== 'Kyoto');
      await loadCategory('Kyoto', CATS[0], true, 12);
      return acts
        .filter((a) => a.topPlace === 'Kyoto' && a.type === '🏯 Sehenswürdigkeit')
        .map((a) => a.title)
        .sort();
    });
    assert.deepEqual(titles, ['Kinkaku-ji', 'Kiyomizu-dera']);
    assert.deepEqual(errors, []);
  },
);

t(
  'Sehenswürdigkeiten: Platzhalter-Kurzinfo wird erkannt; Wikipedia-Drosselung (429) wird abgewartet',
  async () => {
    await open();
    assert.equal(
      await page.evaluate(() =>
        needsDesc({ id: 99, title: 'X', desc: 'Sehenswürdigkeit · Museum · Chuo Ward, Kyoto' }),
      ),
      true,
    );
    assert.equal(
      await page.evaluate(() =>
        needsDesc({
          id: 98,
          title: 'X',
          desc: 'Der Goldene Pavillon ist ein Zen-Tempel mit Blattgold.',
        }),
      ),
      false,
    );
    let calls = 0;
    await page.route(/en\.wikipedia\.org\/w\/api\.php/, (r) => {
      calls++;
      if (calls === 1)
        return r.fulfill({
          status: 429,
          headers: { 'access-control-allow-origin': '*', 'retry-after': '1' },
          body: '',
        });
      r.fulfill({
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ ok: 1 }),
      });
    });
    const d = await page.evaluate(() =>
      fetchWikiJson('https://en.wikipedia.org/w/api.php?action=query&format=json'),
    );
    assert.deepEqual(d, { ok: 1 });
    assert.equal(calls, 2);
    assert.deepEqual(errors, []);
  },
);

t(
  'Restaurants/Geschäfte: Kurzform wird weder übersetzt noch von der KI überschrieben',
  async () => {
    const seed = FIXTURE();
    seed.tp_acts = JSON.stringify([
      {
        id: 61,
        topPlace: 'Tokio',
        type: '🍣 Restaurant',
        title: 'Menya Musashi',
        desc: 'Restaurant · Ramen · Shinjuku, Tokio',
        lat: 35.69,
        lng: 139.7,
      },
      {
        id: 62,
        topPlace: 'Tokio',
        type: '🛍️ Shopping',
        title: 'Don Quijote',
        desc: 'Geschäft · Souvenirs · Shibuya, Tokio',
        lat: 35.66,
        lng: 139.7,
      },
      {
        id: 63,
        topPlace: 'Tokio',
        type: '🏯 Sehenswürdigkeit',
        title: 'Tokyo Tower',
        desc: 'Sehenswürdigkeit · Turm · Minato, Tokio',
        lat: 35.6586,
        lng: 139.7454,
      },
    ]);
    let translated = [];
    await open(seed);
    await page.route(/translate\.googleapis\.com|\/api\/translate$|mymemory/, (r) => {
      translated.push(r.request().url());
      r.abort();
    });
    await page.waitForTimeout(800);
    assert.deepEqual(await page.evaluate(() => acts.map((a) => [a.id, needsDesc(a)])), [
      [61, false],
      [62, false],
      [63, true],
    ]);
    assert.deepEqual(await page.evaluate(() => acts.map((a) => a.desc)), [
      'Restaurant · Ramen · Shinjuku, Tokio',
      'Geschäft · Souvenirs · Shibuya, Tokio',
      'Sehenswürdigkeit · Turm · Minato, Tokio',
    ]);
    assert.equal(translated.length, 0, 'nichts maschinell übersetzt');
    assert.deepEqual(errors, []);
  },
);

t('Etappe: Mietwagen mit echter Straßenroute (OSRM), gemerkt; ohne Antwort Schätzung', async () => {
  await open();
  let asked = 0;
  await page.route(/router\.project-osrm\.org/, (r) => {
    asked++;
    r.fulfill({
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ code: 'Ok', routes: [{ distance: 108600, duration: 5594 }] }),
    });
  });
  await go('view-places', 'Stationen');
  await page.evaluate(() => {
    places[1].transport = 'Mietwagen';
    places[1].transit = null;
    saveData();
  });
  const sum = () =>
    page
      .locator('#placesList .transit-leg', { hasText: 'Weiter nach Kyoto' })
      .locator(':scope > summary');
  await page.waitForFunction(() =>
    /Mietwagen · 109 km · 1 Std\. 35 Min\./.test(
      document.querySelector('#placesList')?.innerText || '',
    ),
  );
  assert.match(await sum().innerText(), /Mietwagen · 109 km · 1 Std\. 35 Min\./);
  await sum().click();
  assert.match(
    await page.locator('#placesList .transit-leg[open] .transit-basis').textContent(),
    /Straßenroute 109 km \(OpenStreetMap\)/,
  );
  // Gemerkt: neu zeichnen fragt nicht erneut
  await page.evaluate(() => {
    renderPlaces();
  });
  assert.equal(asked, 1);
  // Bus nutzt dieselbe Route, aber langsamer und als Schätzung
  await page.evaluate(() => {
    places[1].transport = 'Bus';
    saveData();
  });
  await page.waitForFunction(() =>
    /Bus · 109 km · ca\. 2 Std\./.test(document.querySelector('#placesList')?.innerText || ''),
  );
  assert.equal(asked, 1);
  assert.deepEqual(errors, []);
});

t(
  'Aktivitäten: Liste bleibt beim Neuaufbau und beim Nachladen eines Bildes an derselben Stelle',
  async () => {
    const seed = FIXTURE();
    seed.tp_acts = JSON.stringify(
      Array.from({ length: 30 }, (_, i) => ({
        id: 500 + i,
        topPlace: 'Tokio',
        type: '🏯 Sehenswürdigkeit',
        title: `Ort ${i}`,
        desc: 'Text.',
        lat: 35.68 + i * 0.001,
        lng: 139.76,
        imgTried: Date.now(),
      })),
    );
    await open(seed);
    await go('view-activities', 'Aktivitäten');
    await page.evaluate(() => {
      setFilter('Tokio');
    });
    const probe = () =>
      page.evaluate(() => {
        const top = document.getElementById('activitiesList').getBoundingClientRect().top;
        const cards = [...document.querySelectorAll('#activitiesList .act-card[data-act-id]')];
        // Am Listenende kann die letzte Karte den ganzen Bereich füllen
        const c = cards.find((x) => x.getBoundingClientRect().top > top + 50) || cards.at(-1);
        return c && { id: c.dataset.actId, top: Math.round(c.getBoundingClientRect().top - top) }; // relativ zur Liste (Kopf klappt ein)
      });
    // gleiche Karte, höchstens 1 px Unterschied (der Browser rundet Scroll-Positionen auf ganze Pixel)
    const same = (a, b, msg) => {
      assert.equal(a?.id, b?.id, msg);
      assert.ok(Math.abs(a.top - b.top) <= 1, `${msg || ''} ${JSON.stringify([a, b])}`);
    };
    await page.evaluate(() => {
      const c = document.querySelectorAll('#activitiesList .act-card')[12];
      c.scrollIntoView({ block: 'start' });
    });
    await page.waitForTimeout(450); // Kopfbereich klappt ein
    const before = await probe();
    assert.ok(before);
    // Neuaufbau (z. B. nach deutschem Namen oder Bewertung)
    await page.evaluate(() => renderActs());
    same(await probe(), before);
    // Bild ersetzt den Platzhalter einer Karte oberhalb: sichtbare Karte bleibt stehen
    await page.evaluate(() => {
      const list = document.getElementById('activitiesList'),
        top = list.getBoundingClientRect().top;
      const cards = [...list.querySelectorAll('.act-card')];
      const above = cards[cards.findIndex((c) => c.getBoundingClientRect().top >= top - 1) - 1];
      const img = document.createElement('img');
      img.className = 'act-img';
      img.style.height = '160px';
      keepScrollAnchor(() => above.querySelector('.act-img-slot').replaceChildren(img));
    });
    same(await probe(), before);
    // Am Listenende: weitere Aktivitäten kommen dazu und werden nach Entfernung oberhalb einsortiert
    await page.evaluate(() => {
      const l = document.getElementById('activitiesList');
      l.scrollTop = l.scrollHeight;
    });
    await page.waitForTimeout(450);
    const atEnd = await probe();
    await page.evaluate(() => {
      // gleiche Stelle wie die erste (nächstgelegene) Karte → werden ganz oben einsortiert
      const first = acts.find(
        (a) => String(a.id) === document.querySelector('#activitiesList .act-card').dataset.actId,
      );
      for (let i = 0; i < 5; i++)
        acts.push({
          id: 700 + i,
          topPlace: 'Tokio',
          type: '🏯 Sehenswürdigkeit',
          title: `Neu ${i}`,
          desc: 'Neu.',
          lat: first.lat,
          lng: first.lng,
          imgTried: Date.now(),
        });
      renderActs();
    });
    same(await probe(), atEnd, 'neue Einträge oberhalb verschieben die Ansicht nicht');
    // Später wächst eine Karte oberhalb (z. B. „Mehr anzeigen“ oder nachgeladene Ideen) – ohne Zutun der Liste
    await page.waitForTimeout(150);
    const mid = await probe();
    await page.evaluate(() => {
      const list = document.getElementById('activitiesList'),
        top = list.getBoundingClientRect().top;
      const cards = [...list.querySelectorAll('.act-card')];
      const above = cards[cards.findIndex((c) => c.getBoundingClientRect().top >= top - 1) - 1];
      above
        .querySelector('.act-body')
        .insertAdjacentHTML('beforeend', '<div style="height:90px">Ideen</div>');
    });
    await page.waitForTimeout(150);
    same(await probe(), mid, 'Karte darüber wächst: sichtbare Karte bleibt stehen');
    assert.deepEqual(errors, []);
  },
);

t(
  'Mehr anzeigen bleibt offen, bis man Weniger anzeigen tippt; gekappte KI-Texte werden repariert',
  async () => {
    const seed = FIXTURE();
    const long =
      'Die Samurai-Residenz ist ein für Besucher geöffneter Nachbau einer 1868 abgebrannten Residenz in der Burgstadt. ' +
      'Sie vermittelt Einblicke in den Alltag einer Samurai-Familie mit Wohnräumen, Küche und Bogenschießstand. ' +
      'Im Garten stehen ein Teehaus und eine alte Reismühle, die man besichtigen kann. ' +
      'Ein Rundgang dauert etwa eine Stunde.';
    const short = long.slice(0, long.indexOf(' Ein Rundgang'));
    seed.tp_acts = JSON.stringify([
      {
        id: 950,
        topPlace: 'Tokio',
        type: '🏯 Sehenswürdigkeit',
        title: 'Residenz',
        desc: long,
        descDe: true,
        srcV: 99,
        lat: 35.68,
        lng: 139.76,
        imgTried: Date.now(),
      },
      {
        id: 951,
        topPlace: 'Tokio',
        type: '🏯 Sehenswürdigkeit',
        title: 'Gekappt',
        desc: 'Ein Nachbau in der Burgstadt. Sie vermittelt Einblicke in die…',
        descDe: true,
        srcV: 4,
        lat: 35.69,
        lng: 139.76,
        imgTried: Date.now(),
      },
    ]);
    await open(seed);
    const fixed = await page.evaluate(() => acts.find((a) => a.id === 951));
    assert.equal(fixed.desc, 'Ein Nachbau in der Burgstadt.');
    assert.equal(fixed.srcV, 0, 'wird aus den Quellen neu geschrieben');
    assert.equal(
      await page.evaluate(() =>
        cleanAiDesc('Erster Satz hier. Zweiter Satz ist ganz da. Dritter bricht ab in'),
      ),
      'Erster Satz hier. Zweiter Satz ist ganz da.',
    );
    // Wikipedia-Auszug mit verlorener Zahl („beträgt km2“): der Satz fällt weg, der Rest bleibt
    const dam =
      'Der Damm dient dem Hochwasserschutz. Das Einzugsgebiet des Staudamms beträgt km2. Der Bau wurde 1963 abgeschlossen.';
    assert.equal(
      await page.evaluate((t) => summarizeText(t), dam),
      'Der Damm dient dem Hochwasserschutz. Der Bau wurde 1963 abgeschlossen.',
    );
    assert.equal(
      await page.evaluate((t) => cleanAiDesc(t), dam),
      'Der Damm dient dem Hochwasserschutz. Der Bau wurde 1963 abgeschlossen.',
    );
    assert.equal(
      await page.evaluate(() =>
        summarizeText('Der Berg ist 56 km2 groß und liegt auf 1200 m Höhe.'),
      ),
      'Der Berg ist 56 km2 groß und liegt auf 1200 m Höhe.',
    );
    await page.setViewportSize({ width: 360, height: 800 });
    await go('view-activities', 'Aktivitäten');
    await page.evaluate(() => setFilter('Tokio'));
    const card = page.locator('.act-card[data-act-id="950"]');
    const toggle = card.locator('.act-desc-toggle');
    await toggle.waitFor();
    assert.equal(await card.locator('.act-desc').textContent(), short);
    await toggle.click();
    await assert.doesNotReject(card.getByText('Weniger anzeigen').waitFor());
    // Liste baut sich im Hintergrund neu auf (Bilder, Kurzinfos …): bleibt aufgeklappt
    await page.evaluate(() => renderActs());
    await page.waitForTimeout(100);
    assert.equal(await toggle.textContent(), 'Weniger anzeigen');
    assert.equal(await card.locator('.act-desc').textContent(), long, 'ganzer Text sichtbar');
    await toggle.click();
    assert.equal(await toggle.textContent(), 'Mehr anzeigen');
    await page.evaluate(() => renderActs());
    await page.waitForTimeout(100);
    assert.equal(
      await card.locator('.act-desc').textContent(),
      short,
      'zugeklappt: die ersten 3 Sätze',
    );
    assert.deepEqual(errors, []);
  },
);

t(
  'KI-Beschreibungen kommen von der eigenen Worker-KI, Pollinations wird nicht gefragt',
  async () => {
    const seed = FIXTURE();
    seed.tp_acts = JSON.stringify([
      {
        id: 901,
        topPlace: 'Tokio',
        type: '🏯 Sehenswürdigkeit',
        title: 'Testtempel',
        desc: '',
        lat: 35.7,
        lng: 139.8,
      },
    ]);
    await open(seed);
    let poll = 0,
      body = null;
    await page.route(/pollinations/, (r) => {
      poll++;
      r.abort();
    });
    await page.route(/\/api\/summarize$/, (r) => {
      body = JSON.parse(r.request().postData());
      r.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          text: JSON.stringify({
            d: [{ i: 0, t: 'Ein ruhiger Tempel mit schönem Garten, gut für eine kurze Pause.' }],
          }),
        }),
      });
    });
    await resetAi();
    await page.evaluate(() => fillMissingDescs());
    await page.waitForFunction(
      () => acts.find((a) => a.id === 901).desc.startsWith('Ein ruhiger Tempel'),
      null,
      { timeout: 10000 },
    );
    assert.match(body.system, /Reiseführer-Texte/);
    assert.equal(poll, 0);
    assert.deepEqual(errors, []);
  },
);

t(
  'Sehenswürdigkeiten: Universitäten und Bahnhöfe fliegen raus – außer denkmalgeschützt, im Reiseführer oder eigene',
  async () => {
    const seed = FIXTURE();
    const s = (id, title, extra = {}) => ({
      id,
      topPlace: 'Tokio',
      type: '🏯 Sehenswürdigkeit',
      title,
      desc: 'Text.',
      lat: 35.68,
      lng: 139.76,
      ...extra,
    });
    seed.tp_acts = JSON.stringify([
      s(1, 'Nagoya University'),
      s(2, '名古屋駅'),
      s(3, 'Tokyo Station', { badges: ['Wichtiges Kulturgut Japans'] }),
      s(4, 'Kyoto Station', { voyage: 'en' }),
      s(5, 'Shinjuku Station', { favorite: true }),
      s(6, 'Burg Edo'),
      { ...s(7, 'Ueno Station'), type: '🍣 Restaurant' },
    ]);
    await open(seed);
    assert.deepEqual(
      await page.evaluate(() => acts.map((a) => a.id).sort((x, y) => x - y)),
      [3, 4, 5, 6, 7],
    );
    // Anreicherung: Wikidata-Art „Universität“ ohne Schutzstatus entfernt den Eintrag
    await page.evaluate(() => {
      acts.push({
        id: 8,
        topPlace: 'Tokio',
        type: '🏯 Sehenswürdigkeit',
        title: 'Sophia',
        desc: 'Text.',
        lat: 35.68,
        lng: 139.76,
      });
      window.actSources.gather = async () => ({
        qid: 'Q1',
        texts: [],
        facts: [],
        badges: [],
        kinds: ['private Universität'],
        nameDe: 'Sophia-Universität',
        sources: [],
      });
      enrichActs();
    });
    await page.waitForFunction(() => !acts.some((a) => a.id === 8), null, { timeout: 10000 });
    assert.deepEqual(errors, []);
  },
);

t(
  'Aktivitäten: doppelte Einträge werden zusammengeführt (Favorit und Tagesplan bleiben)',
  async () => {
    const seed = FIXTURE();
    const s = (id, title, extra = {}) => ({
      id,
      topPlace: 'Tokio',
      type: '🏯 Sehenswürdigkeit',
      title,
      desc: 'Text.',
      lat: 35.6852,
      lng: 139.7528,
      ...extra,
    });
    seed.tp_acts = JSON.stringify([
      s(1, 'Imperial Palace', { wikidata: 'Q1' }),
      s(2, '皇居', { wikidata: 'Q1', favorite: true }),
      s(3, 'Senso-ji', { lat: 35.7148, lng: 139.7967, day: '2026-11-20' }),
      s(4, 'Sensō-ji', { lat: 35.7149, lng: 139.7966, imgUrl: 'https://x/a.jpg' }),
      s(5, 'Hachiman Shrine', { lat: 35.6, lng: 139.7 }),
      s(6, 'Hachiman Shrine', { lat: 35.65, lng: 139.7 }),
      s(7, 'Tokyo Tower', { wikidata: 'Q2' }),
      s(8, 'Tokyo Skytree', { wikidata: 'Q3' }),
    ]);
    seed.tp_imgfix_v1 = '1';
    await open(seed);
    const list = await page.evaluate(() =>
      acts
        .map((a) => ({ id: a.id, fav: !!a.favorite, day: a.day, img: a.imgUrl }))
        .sort((x, y) => x.id - y.id),
    );
    assert.deepEqual(
      list.map((a) => a.id),
      [2, 3, 5, 6, 7, 8],
      'gleiche Wikidata-ID bzw. gleicher Name am selben Ort → einer; gleichnamige weit auseinander bleiben',
    );
    const senso = list.find((a) => a.id === 3);
    assert.equal(senso.day, '2026-11-20');
    assert.equal(senso.img, 'https://x/a.jpg');
    assert.equal(list.find((a) => a.id === 2).fav, true);
    assert.deepEqual(errors, []);
  },
);

t(
  'Aktivitäten: Kopfbereich bleibt beim Scrollen stehen, kein automatisches Nachladen',
  async () => {
    const seed = FIXTURE();
    seed.tp_acts = JSON.stringify(
      Array.from({ length: 30 }, (_, i) => ({
        id: 800 + i,
        topPlace: 'Tokio',
        type: '🏯 Sehenswürdigkeit',
        title: `Platz ${i}`,
        desc: 'Text.',
        lat: 35.68 + i * 0.002,
        lng: 139.76,
        imgTried: Date.now(),
      })),
    );
    await open(seed);
    await go('view-activities', 'Aktivitäten');
    await page.evaluate(() => setFilter('Tokio'));
    const hidden = () =>
      page.evaluate(() =>
        document.getElementById('view-activities').classList.contains('acts-top-hidden'),
      );
    const scrollTo = (y) =>
      page.evaluate((v) => {
        document.getElementById('activitiesList').scrollTop = v;
      }, y);
    await scrollTo(200);
    await page.waitForTimeout(300);
    await scrollTo(600);
    await page.waitForTimeout(300);
    assert.equal(await hidden(), false);
    assert.ok(
      (await page.locator('#typeFilters').evaluate((e) => e.getBoundingClientRect().height)) > 0,
    );
    assert.deepEqual(errors, []);
  },
);

t(
  'UX-Regeln: kein Herz mehr, Dialog wächst aus dem Tipp, Tab-Wechsel nur kurz, Menü schnell',
  async () => {
    await open();
    await go('view-activities', 'Aktivitäten');
    assert.equal(await page.locator('#activitiesList .btn-favorite-act').count(), 0);
    // Dialog: Ursprung = Tippstelle
    const box = await page
      .locator('#activitiesList [data-act-id="12"] .btn-plan-act')
      .boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const dlg = page.locator('dialog[open]').first();
    await dlg.waitFor();
    assert.ok(
      await dlg.evaluate(
        (d) => d.classList.contains('from-tap') && /px .*px/.test(d.style.transformOrigin),
      ),
      'Dialog wächst aus Tippstelle',
    );
    await page.keyboard.press('Escape');
    // Tab-Leiste: kurzer Überblender statt Slide, Einblend-Staffel nur beim ersten Besuch
    await go('view-home', 'Start');
    await page.waitForTimeout(1300); // erstes Einblenden abgeschlossen
    await go('view-places', '');
    assert.ok(
      await page
        .locator('#view-places')
        .evaluate((v) => v.classList.contains('nav-quick') && !v.classList.contains('nav-forward')),
    );
    await go('view-home', 'Start');
    await page.waitForTimeout(50);
    assert.equal(await page.locator('#view-home .reveal').count(), 0, 'kein erneutes Einblenden');
    // Menü: alle Punkte binnen 400 ms an ihrem Platz
    await page.click('#menuBtn');
    await page.waitForTimeout(420);
    const offs = await page
      .locator('#drawer button.menu-item')
      .evaluateAll((els) => els.map((e) => getComputedStyle(e).transform));
    assert.ok(
      offs.every(
        (tf) =>
          tf === 'none' ||
          /matrix\(1, 0, 0, 1, 0, 0(\.\d+)?\)/.test(tf) ||
          Math.abs(+tf.split(',')[5]?.replace(')', '') || 0) < 1.5,
      ),
      JSON.stringify(offs),
    );
    assert.deepEqual(errors, []);
  },
);

t(
  'UX-Regeln: Tagesplan-Häkchen hat 44-px-Trefferfläche, Packliste federt am oberen Rand',
  async () => {
    await open();
    await go('view-dayplan', 'Tagesplan');
    await pickDay(day(3));
    const hit = await page.locator('#dayPlanList .plan-check-hit').first().boundingBox();
    assert.ok(hit.width >= 42 && hit.height >= 42, JSON.stringify(hit));
    await page.locator('#dayPlanList .plan-check-hit').first().click();
    assert.ok(await page.locator('#dayPlanList .plan-check').first().isChecked());
    await go('view-home', 'Start');
    await page.evaluate(() => openPackSheet());
    await page.waitForTimeout(450);
    const sh = await page.locator('#packSheet').boundingBox();
    await page.mouse.move(sh.x + sh.width / 2, sh.y + 20);
    await page.mouse.down();
    await page.mouse.move(sh.x + sh.width / 2, sh.y - 300, { steps: 5 });
    const ty = await page.locator('#packSheet').evaluate((e) => e.style.transform);
    await page.mouse.up();
    const v = parseFloat(ty.match(/-?[\d.]+/)[0]);
    assert.ok(v < 0 && v > -19, ty);
  },
);

t(
  'Cloud: synchronisiert automatisch (Start + nach Änderung), abgelaufene Anmeldung trennt nicht',
  async () => {
    const drive = fakeDrive();
    const seed = Object.assign(FIXTURE(), {
      tp_sync_meta: JSON.stringify({ enabled: true }),
      tp_sync_token: JSON.stringify({ token: 't', exp: Date.now() + 3600e3 }),
    });
    await open(seed);
    await page.route(/^https:\/\/www\.googleapis\.com\//, (r) => drive.handle(r));
    const tripFile = () =>
      [...drive.files.values()].find((f) => f.name === 'trip-planer-sync.json');
    // Start: ohne Tippen hochgeladen
    await page.waitForFunction(
      () => !!JSON.parse(localStorage.getItem('tp_sync_meta')).lastSync,
      null,
      { timeout: 8000 },
    );
    assert.ok(tripFile(), 'Datei beim Start angelegt');
    // Änderung: kurz danach automatisch hochgeladen
    await page.evaluate(() => {
      places[0].hotel = 'Neues Hotel Shinjuku';
      persist();
    });
    await page.waitForFunction(() => true, null, { timeout: 100 });
    for (let i = 0; i < 40 && !/Neues Hotel Shinjuku/.test(tripFile().body.toString()); i++)
      await page.waitForTimeout(250);
    assert.match(tripFile().body.toString(), /Neues Hotel Shinjuku/);
    // Token abgelaufen (Browser): kein Popup, Sync bleibt verbunden, Status sagt, was zu tun ist
    await page.evaluate(() =>
      localStorage.setItem('tp_sync_token', JSON.stringify({ token: 'alt', exp: Date.now() - 1 })),
    );
    await page.evaluate(() => TripPlannerSync.syncNow().catch((e) => e.message));
    assert.equal(await page.evaluate(() => TripPlannerSync.isEnabled()), true);
    assert.match(await page.evaluate(() => TripPlannerSync.statusText()), /Anmeldung abgelaufen/);
    assert.equal(
      await page.evaluate(() => !!document.querySelector('script[src*="accounts.google.com"]')),
      false,
      'kein Google-Popup ohne Tippen',
    );
    assert.deepEqual(errors, []);
  },
);

t(
  'Aktivitäten: nur bekannte Sehenswürdigkeiten – kleine Schreine ohne englischen/deutschen Artikel fallen weg',
  async () => {
    const seed = FIXTURE();
    seed.tp_acts = JSON.stringify([
      ...JSON.parse(seed.tp_acts),
      {
        id: 51,
        topPlace: 'Kyoto',
        type: '🏯 Sehenswürdigkeit',
        title: '若宮八幡宮',
        desc: 'Schrein',
        lat: 35.0,
        lng: 135.77,
        wikidata: 'Q801',
      },
      {
        id: 52,
        topPlace: 'Kyoto',
        type: '🏯 Sehenswürdigkeit',
        title: '小さな祠',
        desc: 'Schrein',
        lat: 35.0,
        lng: 135.771,
      },
      {
        id: 53,
        topPlace: 'Kyoto',
        type: '🏯 Sehenswürdigkeit',
        title: 'Kiyomizu-dera',
        desc: 'Tempel',
        lat: 34.99,
        lng: 135.78,
        wikidata: 'Q802',
      },
      {
        id: 54,
        topPlace: 'Kyoto',
        type: '🏯 Sehenswürdigkeit',
        title: '恵比寿神社',
        desc: 'Schrein',
        lat: 35.0,
        lng: 135.772,
        favorite: true,
      },
    ]);
    const cors = { 'access-control-allow-origin': '*' };
    const ctxRoutes = async () => {
      await page.route(/wikidata\.org\/w\/api\.php.*sitelinks/, (r) => {
        const ids = decodeURIComponent(new URL(r.request().url()).searchParams.get('ids')).split(
          '|',
        );
        const known = {
          Q802: { enwiki: { title: 'Kiyomizu-dera' } },
          Q812: { enwiki: { title: 'Yasaka Shrine' } },
        };
        r.fulfill({
          contentType: 'application/json',
          headers: cors,
          body: JSON.stringify({
            entities: Object.fromEntries(ids.map((id) => [id, { sitelinks: known[id] || {} }])),
          }),
        });
      });
      await fakeWorker({
        geoapify: () => ({
          features: [
            ['稲荷社', 35.01, 135.761, 'Q811'],
            ['八坂神社', 35.0037, 135.7785, 'Q812'],
            ['Kleiner Tempel', 35.011, 135.762, ''],
          ].map(([n, lat, lng, q]) => ({
            properties: {
              name: n,
              categories: ['tourism.sights'],
              ...(q ? { wiki_and_media: { wikidata: q } } : {}),
            },
            geometry: { coordinates: [lng, lat] },
          })),
        }),
      });
    };
    await open(seed);
    await ctxRoutes();
    // Aufräumen beim Start: unbekannte Schreine weg, Favorit und bekannter Tempel bleiben
    await page.evaluate(() => {
      localStorage.removeItem('tp_sightfix_v1');
      return pruneObscureSights();
    });
    const kept = await page.evaluate(() =>
      acts
        .filter((a) => a.topPlace === 'Kyoto')
        .map((a) => a.title)
        .sort(),
    );
    assert.deepEqual(kept, ['Fushimi Inari', 'Kiyomizu-dera', '恵比寿神社']);
    // Neu laden: nur der Ort mit englischem Artikel kommt, unter seinem englischen Namen
    const added = await page.evaluate(async () => {
      const before = new Set(acts.map((a) => a.id));
      await loadCategory('Kyoto', CATS[0], true, 10);
      return acts.filter((a) => !before.has(a.id)).map((a) => a.title);
    });
    assert.deepEqual(added, ['Yasaka Shrine']);
    assert.deepEqual(errors, []);
  },
);

t(
  'Cloud: ToDos werden mit synchronisiert und beim Übernehmen eines Stands ohne ToDos nie gelöscht',
  async () => {
    const drive = fakeDrive();
    const todos = JSON.stringify({
      v: 1,
      items: [
        { id: 'x1', t: 'JR Pass abholen', done: false },
        { id: 'x2', t: 'Onsen reservieren', done: false },
      ],
    });
    await openWithDrive(drive, Object.assign(FIXTURE(), { tp_todos: todos }));
    assert.equal((await page.evaluate(() => TripPlannerSync.syncNow())).action, 'created');
    const file = [...drive.files.values()].find((f) => f.name === 'trip-planer-sync.json');
    assert.match(file.body.toString(), /JR Pass abholen/, 'ToDos landen in der Cloud');
    // Anderes Gerät mit älterer Version lädt einen Stand OHNE ToDos hoch
    const remote = JSON.parse(file.body.toString());
    delete remote.data.tp_todos;
    delete remote.rev; // ältere Versionen schreiben keine Kennung
    remote.data.tp_tripname = 'Japan im Winter';
    file.body = Buffer.from(JSON.stringify(remote));
    file.modifiedTime = new Date(Date.now() + 60000).toISOString();
    await page.evaluate(() => TripPlannerSync.syncNow().catch(() => {}));
    await page.waitForFunction(() => localStorage.getItem('tp_tripname') === 'Japan im Winter');
    assert.equal(
      JSON.parse(await page.evaluate(() => localStorage.getItem('tp_todos'))).items.length,
      2,
      'ToDos bleiben erhalten',
    );
  },
);

t(
  'Rettung: von einem früheren Cloud-Abgleich gelöschte ToDos kommen aus der Sicherung zurück',
  async () => {
    const seed = FIXTURE();
    const todos = JSON.stringify({
      v: 1,
      items: [{ id: 'x1', t: 'JR Pass abholen', done: false }],
    });
    seed.tp_backup_before_import = JSON.stringify({
      app: 'trip-planer',
      label: 'Automatische Sicherung vor Cloud-Abgleich',
      data: { tp_places: seed.tp_places, tp_tripname: seed.tp_tripname, tp_todos: todos },
    });
    await open(seed);
    assert.equal(
      JSON.parse(await page.evaluate(() => localStorage.getItem('tp_todos'))).items[0].t,
      'JR Pass abholen',
    );
    await page.evaluate(() => switchView('view-todos', 'ToDos'));
    await page.locator('#view-todos', { hasText: 'JR Pass abholen' }).waitFor();
    assert.deepEqual(errors, []);
  },
);

t(
  'Aktivitäten: japanischer Schrein über die japanische Wikipedia erkannt, Ereignisse und Doppelte fallen weg',
  async () => {
    const seed = FIXTURE();
    seed.tp_places = JSON.stringify([
      { id: 1, name: 'Miyazaki', nights: 2, lat: 31.9077, lng: 131.4202 },
    ]);
    seed.tp_acts = '[]';
    await open(seed);
    const cors = { 'access-control-allow-origin': '*' };
    const json = (r, body) =>
      r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    await fakeWorker({
      geoapify: () => ({
        features: [
          ['宮崎神宮', 31.9318, 131.4243],
          ['明治百年記念碑', 31.91, 131.421],
          ['Eda-jinja', 31.9614, 131.4612],
        ].map(([n, lat, lng]) => ({
          properties: { name: n, categories: ['tourism.sights'] },
          geometry: { coordinates: [lng, lat] },
        })),
      }),
    });
    await page.route(/en\.wikipedia\.org\/w\/api\.php.*list=geosearch/, (r) =>
      json(r, {
        query: {
          geosearch: [
            { title: 'Eda Shrine', lat: 31.9616, lon: 131.461, type: 'landmark' },
            { title: 'Battle of Miyazaki', lat: 31.908, lon: 131.42, type: null },
            { title: 'Minami-Miyazaki Station', lat: 31.89, lon: 131.42, type: 'railwaystation' },
          ],
        },
      }),
    );
    await page.route(/ja\.wikipedia\.org\/w\/api\.php.*prop=pageprops/, (r) => {
      const titles = decodeURIComponent(
        new URL(r.request().url()).searchParams.get('titles'),
      ).split('|');
      json(r, {
        query: {
          pages: titles.map((t) =>
            t === '宮崎神宮'
              ? {
                  title: t,
                  pageprops: { wikibase_item: 'Q704686' },
                  coordinates: [{ lat: 31.9319, lon: 131.4241 }],
                }
              : { title: t, missing: true },
          ),
        },
      });
    });
    await page.route(/(en|de)\.wikipedia\.org\/w\/api\.php.*prop=pageprops/, (r) => {
      const titles = decodeURIComponent(
        new URL(r.request().url()).searchParams.get('titles'),
      ).split('|');
      json(r, { query: { pages: titles.map((t) => ({ title: t, missing: true })) } });
    });
    await page.route(/wikidata\.org\/w\/api\.php.*sitelinks/, (r) => {
      const ids = decodeURIComponent(new URL(r.request().url()).searchParams.get('ids')).split('|');
      json(r, {
        entities: Object.fromEntries(
          ids.map((id) => [
            id,
            { sitelinks: id === 'Q704686' ? { enwiki: { title: 'Miyazaki Jingū' } } : {} },
          ]),
        ),
      });
    });
    await crawlIdle(); // die Suche beim Start lief noch ohne die Stubs – abwarten, dann neu laden
    const titles = await page.evaluate(async () => {
      await loadCategory('Miyazaki', CATS[0], true, 10);
      return acts.map((a) => a.title).sort();
    });
    assert.equal(titles.includes('Miyazaki Jingū'), true, JSON.stringify(titles));
    assert.equal(
      titles.filter((t) => /^Eda/.test(t)).length,
      1,
      'Eda-jinja = Eda Shrine nur einmal',
    );
    assert.equal(
      titles.some((t) => /Battle|Station|記念碑|宮崎神宮/.test(t)),
      false,
      JSON.stringify(titles),
    );
  },
);

t(
  'Stufe 1: Erststart ohne zweiten Reise-Knopf, Erinnerungen als Karte statt ungefragter Abfrage',
  async () => {
    await open({ tp_onboarded: '1' });
    await page.evaluate(() => openSettings());
    assert.equal(
      await page.locator('#btnNewTrip').isHidden(),
      true,
      'kein „Neue Reise“ beim ersten Einrichten',
    );
    assert.equal((await page.locator('#s-save').innerText()).trim(), 'Reise anlegen');
    assert.match(await page.locator('#s-trust').innerText(), /Kein Konto nötig/);
    await page.keyboard.press('Escape');
    await ctx.close();
    // Mit Station: Karte „Erinnerungen einschalten?“ (Browser fragt erst nach Tipp darauf)
    await open();
    await page.evaluate(() => {
      Object.defineProperty(Notification, 'permission', { get: () => 'default' });
      renderHome();
    });
    await page.locator('#homeNotifyAsk').waitFor();
    await page.click('#homeNotifyAsk [data-a="no"]');
    assert.equal(await page.locator('#homeNotifyAsk').count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem('tp_notify_asked')), '1');
  },
);

t(
  'Start unterwegs: „Als Nächstes“ ohne Uhrzeit, keine Schnellzugriffe, Tag im Überblick, keine Statistik',
  async () => {
    const seed = FIXTURE();
    seed.tp_start = day(-1); // Reise läuft: heute in Tokio
    seed.tp_acts = JSON.stringify([
      {
        id: 901,
        topPlace: 'Tokio',
        type: '🏯 Sehenswürdigkeit',
        title: 'Frühstück',
        desc: '',
        favorite: true,
        day: day(0),
        dayOrder: 0,
        time: '00:00',
        dayDone: true,
      },
      {
        id: 902,
        topPlace: 'Tokio',
        type: '🏯 Sehenswürdigkeit',
        title: 'Senso-ji',
        desc: '',
        lat: 35.7148,
        lng: 139.7967,
        favorite: true,
        day: day(0),
        dayOrder: 1,
        time: '23:59',
      },
    ]);
    await open(seed);
    await page.waitForFunction(() => !document.getElementById('homeToday').hidden);
    assert.ok(await page.locator('#view-home.is-trip').count());
    assert.doesNotMatch(
      await page.locator('#homeToday, #homeDay').allInnerTexts().then(String),
      /\d\d:\d\d/,
    );
    assert.match(await page.locator('#homeToday').innerText(), /Senso-ji/);
    assert.equal(
      await page.locator('#homeToday .home-route-btn.primary').count(),
      1,
      'nur „Los“ ist rot',
    );
    assert.equal(await page.locator('#homeNext .home-route-btn.primary').count(), 0);
    assert.equal(await page.locator('#homeQuick, .home-quick-btn').count(), 0);
    assert.match(await page.locator('#homeDay .home-day-count').innerText(), /1 von 2 erledigt/);
    assert.match(await page.locator('#homeDay .home-day-row.is-done').innerText(), /Frühstück/);
    assert.match(await page.locator('#homeDay .home-day-row.is-next').innerText(), /Senso-ji/);
    assert.equal(await page.locator('#homeStats').isVisible(), false);
    assert.deepEqual(errors, []);
  },
);

t('Start vor der Reise: kein „Heute“-Block, Statistik sichtbar', async () => {
  await open();
  assert.equal(await page.locator('#view-home.is-trip').count(), 0);
  assert.equal(await page.locator('#homeToday').isVisible(), false);
  assert.ok(await page.locator('#homeStats').isVisible());
});

t(
  'Ort-Sheet: Aktivität antippen – gleiche Knöpfe, Vorschlag plant den Tag ein, Tagesplan öffnet dasselbe Sheet',
  async () => {
    await open();
    await go('view-activities', 'Aktivitäten');
    await page.evaluate(() => setFilter('Kyoto'));
    await page.locator('#activitiesList [data-act-id="13"] .btn-plan-act').waitFor(); // Liste kann gerade neu aufgebaut werden
    await page.locator('#activitiesList [data-act-id="13"] .act-open').click();
    const sheet = page.locator('#modal-poi[open]');
    await sheet.waitFor();
    assert.equal(await sheet.locator('.poi-title').innerText(), 'Fushimi Inari');
    assert.match(await sheet.locator('.poi-meta').first().innerText(), /Sehenswürdigkeit/);
    assert.deepEqual(
      (await sheet.locator('.poi-actions > .btn').allInnerTexts()).map((x) => x.trim()),
      ['Einplanen', 'Route'],
    );
    assert.equal(await sheet.locator('.poi-actions .poi-more').count(), 1);
    // Vorschlag: ein Tag in Kyoto; ein Tipp plant dort ein, der Knopf zeigt dann das Datum
    const hint = sheet.locator('.poi-hint');
    assert.match(await hint.innerText(), /Passt zu Tag \d+ .* in Kyoto/);
    await hint.click();
    const a = await page.evaluate(() => acts.find((x) => x.id === 13));
    assert.ok(a.day && a.favorite);
    assert.ok((await page.evaluate(() => placeDays('Kyoto'))).includes(a.day));
    await page.waitForFunction(() => document.querySelector('#modal-poi .poi-plan.is-planned'));
    assert.equal(await sheet.locator('.poi-hint').count(), 0);
    await page.keyboard.press('Escape');
    // Im Tagesplan: Text antippen öffnet dasselbe Sheet
    await go('view-dayplan', 'Tagesplan');
    await pickDay(a.day);
    await dayCard(a.day)
      .locator('.dayplan-item-text[role="button"]', { hasText: 'Fushimi Inari' })
      .click();
    await sheet.waitFor();
    assert.equal(await sheet.locator('.poi-title').innerText(), 'Fushimi Inari');
    // Auf der Karte: derselbe Inhalt im Karten-Sheet, die Karte zeigt den Ort
    await sheet.locator('.poi-more summary').click();
    await sheet.locator('.att-menu-list button', { hasText: 'Auf der Karte' }).click();
    await page.waitForFunction(
      () =>
        document.getElementById('view-map').classList.contains('active') &&
        document.querySelector('#bs-act .poi-title'),
    );
    assert.equal(await page.locator('#modal-poi[open]').count(), 0);
    assert.equal(await page.locator('#bs-act .poi-title').innerText(), 'Fushimi Inari');
    await page.waitForTimeout(1500);
    const c = await page.evaluate(() => map.getCenter());
    assert.ok(
      Math.abs(c.lat - 34.9671) < 0.05 && Math.abs(c.lng - 135.7727) < 0.05,
      'Karte zeigt den Ort, nicht die ganze Route',
    );
    assert.deepEqual(errors, []);
  },
);

t(
  'Ort-Sheet aus der Suche: Name vor Ort, Einplanen übernimmt den Treffer und öffnet die Tagesauswahl',
  async () => {
    await open();
    await go('view-activities', 'Aktivitäten');
    await page.evaluate(() => {
      actSearch = 'Testtempel';
      webCache.set(webNorm('Testtempel'), {
        items: [
          {
            title: 'Testtempel',
            orig: 'テスト寺',
            lat: 35.69,
            lng: 139.7,
            type: '🏯 Sehenswürdigkeit',
            srcs: new Set(['Google']),
            addr: 'Shinjuku, Tokio',
          },
        ],
      });
      poiSheet.openWeb(0);
    });
    const sheet = page.locator('#modal-poi[open]');
    await sheet.waitFor();
    assert.equal(await sheet.locator('.poi-orig').innerText(), 'テスト寺');
    assert.match(await sheet.locator('.poi-meta').last().innerText(), /bei Tokio/);
    const n = await page.evaluate(() => acts.length);
    await sheet.locator('.poi-plan').click();
    await page.locator('#modal-actday[open]').waitFor();
    const added = await page.evaluate(() => acts.at(-1));
    assert.equal(await page.evaluate(() => acts.length), n + 1);
    assert.equal(added.title, 'Testtempel');
    assert.equal(added.orig, 'テスト寺');
    assert.equal(added.topPlace, 'Tokio');
    assert.deepEqual(errors, []);
  },
);

t(
  'Offline-Check: zeigt, was fehlt, lädt Kartenstücke nach; Hinweis auf dem Start kurz vor der Reise',
  async () => {
    const seed = FIXTURE(); // Reise beginnt in 2 Tagen
    await open(seed);
    // Hinweis auf dem Start (2 Tage vorher), „Später“ blendet ihn für heute aus
    await page.locator('#homeOffline').waitFor();
    assert.match(await page.locator('#homeOffline').innerText(), /In 2 Tagen/);
    let tiles = 0;
    const PNG = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    await page.route(/tile\.openstreetmap\.de/, (r) => {
      tiles++;
      r.fulfill({
        contentType: 'image/png',
        headers: { 'access-control-allow-origin': '*' },
        body: PNG,
      });
    });
    await page.locator('#homeOffline button', { hasText: 'Prüfen' }).click();
    const dlg = page.locator('#modal-offline[open]');
    await dlg.waitFor();
    await page.waitForFunction(
      () => document.querySelectorAll('#offline-list .offline-row').length === 7,
    );
    assert.match(await dlg.locator('[data-row="map"]').innerText(), /0 von \d+ Kartenstücken/);
    assert.ok(await dlg.locator('[data-row="map"].is-miss').count());
    assert.match(await dlg.locator('[data-row="docs"]').innerText(), /Noch keine/);
    assert.match(
      await dlg.locator('[data-row="backup"]').innerText(),
      /noch kein vollständiges Backup/,
    );
    await dlg.locator('#offline-fix').click();
    await page.waitForFunction(
      () => document.querySelector('#offline-list [data-row="map"].is-ok'),
      null,
      { timeout: 20000 },
    );
    const need = await page.evaluate(() => offlineCheck.neededTiles().size);
    assert.equal(tiles, need, 'jedes fehlende Kartenstück genau einmal geladen');
    assert.ok(
      await page.evaluate(
        async () =>
          !!(await (
            await caches.open(TILE_CACHE)
          ).match([...offlineCheck.neededTiles().keys()][0])),
      ),
    );
    // Ergebnis gemerkt, Status in den Einstellungen
    assert.ok(
      await page.evaluate(() => JSON.parse(localStorage.getItem('tp_offline_check')).t > 0),
    );
    await page.keyboard.press('Escape');
    await go('view-settings', 'Einstellungen');
    assert.match(await page.locator('#offline-status').innerText(), /Geprüft/);
    await go('view-home', 'Start');
    await page.locator('#homeOffline button', { hasText: 'Später' }).click();
    await page.evaluate(() => renderHome());
    assert.equal(await page.locator('#homeOffline').count(), 0);
    assert.deepEqual(errors, []);
  },
);

t(
  'Sicherung: nur ein vollständiges Backup zählt für den Offline-Check, der JSON-Export nicht',
  async () => {
    await open();
    await page.evaluate(() => {
      localStorage.setItem('tp_last_json_export', String(Date.now() - 3600e3));
    });
    await page.evaluate(() => offlineCheck.open());
    await page.waitForFunction(
      () => document.querySelectorAll('#offline-list .offline-row').length === 7,
    );
    assert.match(
      await page.locator('#modal-offline [data-row="backup"]').innerText(),
      /noch kein vollständiges Backup/,
    );
    assert.equal(
      await page.locator('#modal-offline [data-row="backup"] [data-act="export"]').count(),
      1,
    );
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      localStorage.setItem(
        'tp_last_full_backup',
        JSON.stringify({ at: Date.now() - 3600e3, trips: 2, docs: 3, missing: 0 }),
      );
    });
    await page.evaluate(() => offlineCheck.open());
    await page.waitForFunction(() =>
      /vollständiges Backup vor 1 Std\./.test(
        document.querySelector('#modal-offline [data-row="backup"]')?.innerText || '',
      ),
    );
    assert.equal(
      await page.locator('#modal-offline [data-row="backup"] [data-act="export"]').count(),
      0,
    );
    // Einstellungen zeigen beide Arten getrennt
    await page.keyboard.press('Escape');
    await go('view-settings', 'Einstellungen');
    await page.evaluate(() => renderBackupStatus());
    assert.match(
      await page.locator('#backup-status').innerText(),
      /Vollständiges Backup: .*2 Reisen, 3 Dokumente.*Nur Reisedaten exportiert/,
    );
  },
);

t('Nur Reisedaten exportieren: Datei ohne Dokumente, klar als solche benannt', async () => {
  await open();
  await go('view-settings', 'Einstellungen');
  await page.click('[data-expand="set-p-backup"]');
  const dl = page.waitForEvent('download');
  await page.locator('#set-p-backup [data-click="exportTripData()"]').click();
  await page.waitForFunction(() => document.getElementById('modal-asktext')?.open);
  assert.match(await page.locator('#asktext-title').innerText(), /Nur Reisedaten exportieren/);
  await page.click('#asktext-ok');
  const json = JSON.parse(fs.readFileSync(await (await dl).path(), 'utf8'));
  assert.equal(json.app, 'trip-planer');
  assert.ok(json.data.tp_places && !('docs' in json) && !('trips' in json));
  await page.waitForFunction(() =>
    /Nur Reisedaten exportiert.*ohne Dokumente, unverschlüsselt/.test(
      [...document.querySelectorAll('.sys-toast')].map((t) => t.textContent).join(' '),
    ),
  );
  assert.ok(await page.evaluate(() => Number(localStorage.getItem('tp_last_json_export')) > 0));
  assert.equal(await page.evaluate(() => localStorage.getItem('tp_last_full_backup')), null);
});

t(
  'Vollständiges Backup: alle Reisen und deren Dokumente, Wiederherstellung auf neuem Gerät, nichts gelöscht',
  async () => {
    // Zweite Reise „Korea“ als Snapshot mit eigenem Dokument
    const korea = {
      tp_tripname: 'Korea',
      tp_tripcountry: 'Südkorea',
      tp_start: '2027-05-01',
      tp_places: JSON.stringify([{ id: 1, name: 'Seoul', nights: 3, lat: 37.56, lng: 126.97 }]),
    };
    await open({
      ...FIXTURE(),
      tp_trips: JSON.stringify([
        { id: 'main', name: 'Japan', created: '' },
        { id: 'tkorea', name: 'Korea', created: '' },
      ]),
      tp_active_trip: 'main',
      'tp_trip_data:tkorea': JSON.stringify(korea),
    });
    const png = [...PNG];
    await page.evaluate(async (bytes) => {
      const mk = (id, title) => ({
        id,
        title,
        cat: 'passport',
        kind: 'image',
        created: 1,
        blob: new Blob([new Uint8Array(bytes)], { type: 'image/png' }),
      });
      await documentsFeature.sync.put(mk('dj1', 'Pass Japan Geheim'));
      await documentsFeature.sync.putTripDoc(
        'jp26_documents_tkorea',
        mk('dk1', 'Visum Korea Geheim'),
      );
    }, png);
    await go('view-settings', 'Einstellungen');
    const bytes = await saveFullBackup('backup-passwort');
    assert.equal(bytes.subarray(0, 5).toString(), 'TPBK2');
    for (const secret of ['Tokio', 'Seoul', 'Pass Japan Geheim', 'Visum Korea Geheim'])
      assert.equal(bytes.includes(Buffer.from(secret)), false, secret);
    await page.waitForFunction(() =>
      /Vollständiges verschlüsseltes Backup erstellt: 2 Reisen, 2 Dokumente/.test(
        [...document.querySelectorAll('.sys-toast')].map((t) => t.textContent).join(' '),
      ),
    );
    assert.deepEqual(
      await page.evaluate(() => {
        const f = JSON.parse(localStorage.getItem('tp_last_full_backup'));
        return [f.trips, f.docs];
      }),
      [2, 2],
    );
    await ctx.close();

    // Neues Gerät: leere App, ein eigenes Dokument schon vorhanden (bleibt erhalten)
    await open({ tp_onboarded: '1', tp_places: '[]', tp_acts: '[]', tp_plan: '[]' });
    await page.evaluate(async (bytes) => {
      await documentsFeature.sync.put({
        id: 'local1',
        title: 'Lokal',
        cat: 'other',
        kind: 'image',
        created: 2,
        blob: new Blob([new Uint8Array(bytes)], { type: 'image/png' }),
      });
    }, png);
    await go('view-settings', 'Einstellungen');
    const dialogs = [];
    page.on('dialog', (d) => {
      dialogs.push(d.message());
      d.accept();
    });
    await page.setInputFiles('#importFileInput', {
      name: 'x.tpbackup',
      mimeType: 'application/octet-stream',
      buffer: bytes,
    });
    await markPage();
    await enterPw('backup-passwort', false);
    await page.waitForFunction(
      () =>
        JSON.parse(localStorage.getItem('tp_trips') || '[]').length === 2 &&
        /Tokio/.test(localStorage.getItem('tp_places') || ''),
    );
    await pageReloaded();
    assert.match(dialogs[0], /2 Reisen, 2 Dokumenten und 0 Tagebuchfotos/);
    const st = await page.evaluate(async () => ({
      trips: tripsLoad()
        .map((t) => t.id)
        .sort(),
      korea: JSON.parse(localStorage.getItem('tp_trip_data:tkorea')).tp_tripname,
      main: (await documentsFeature.sync.all()).map((d) => d.title).sort(),
      k: (await documentsFeature.sync.tripDocs('jp26_documents_tkorea')).docs.map((d) => d.title),
    }));
    assert.deepEqual(st, {
      trips: ['main', 'tkorea'],
      korea: 'Korea',
      main: ['Lokal', 'Pass Japan Geheim'],
      k: ['Visum Korea Geheim'],
    });
    assert.deepEqual(errors, []);
  },
);

t(
  'Vollständiges Backup: falsches Passwort, beschädigte und ungültige Dateien ändern nichts',
  async () => {
    await open();
    const r = await page.evaluate(async () => {
      const v = tripVault;
      const doc = {
        id: 'x1',
        title: 'Geheim',
        cat: 'other',
        kind: 'image',
        created: 1,
        blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
      };
      const blob = await v.buildBackup(
        'richtig-richtig',
        {
          app: 'trip-planer',
          format: 2,
          trips: [{ id: 'main', name: 'A', data: { tp_tripname: 'A' } }],
          docTrips: ['main'],
          data: { tp_tripname: 'A' },
        },
        [doc],
      );
      const u = new Uint8Array(await blob.arrayBuffer());
      const tryOpen = async (pw, bytes) => {
        try {
          const x = await v.openBackup(pw, bytes);
          return 'ok:' + x.docs.length;
        } catch (e) {
          return e.code || e.message;
        }
      };
      const flipped = u.slice();
      flipped[flipped.length - 5] ^= 0xff;
      const cut = u.slice(0, u.length - 20);
      return {
        ok: await tryOpen('richtig-richtig', u),
        wrong: await tryOpen('falsch-falsch', u),
        flipped: await tryOpen('richtig-richtig', flipped),
        cut: await tryOpen('richtig-richtig', cut),
        notBackup: await tryOpen('richtig-richtig', new Uint8Array(40)),
        // Zuordnung Dokument → Reise muss passen, Reise-IDs und -Daten müssen gültig sein
        badDocTrips: validateFullBackup(
          { app: 'trip-planer', trips: [{ id: 'main', data: {} }], docTrips: [] },
          [doc],
        ),
        badId: validateFullBackup(
          { app: 'trip-planer', trips: [{ id: '../x', data: {} }], docTrips: [] },
          [],
        ),
        badData: validateFullBackup(
          {
            app: 'trip-planer',
            trips: [{ id: 'main', data: { tp_places: '{kaputt' } }],
            docTrips: [],
          },
          [],
        ),
        good: !!validateFullBackup(
          {
            app: 'trip-planer',
            trips: [{ id: 'main', data: { tp_places: '[]' } }],
            docTrips: ['main'],
          },
          [doc],
        ),
      };
    });
    assert.deepEqual(r, {
      ok: 'ok:1',
      wrong: 'bad-key',
      flipped: 'bad-key',
      cut: 'bad-key',
      notBackup: 'Keine vollständige Backup-Datei.',
      badDocTrips: null,
      badId: null,
      badData: null,
      good: true,
    });
    // Über die Oberfläche: falsches Passwort → Meldung, Reisedaten unverändert
    const before = await page.evaluate(() => localStorage.getItem('tp_places'));
    const bytes = Buffer.from(
      await page.evaluate(async () => [
        ...new Uint8Array(
          await (
            await tripVault.buildBackup(
              'richtig-richtig',
              { app: 'trip-planer', data: { tp_places: '[]' } },
              [],
            )
          ).arrayBuffer(),
        ),
      ]),
    );
    await go('view-settings', 'Einstellungen');
    await page.setInputFiles('#importFileInput', {
      name: 'x.tpbackup',
      mimeType: 'application/octet-stream',
      buffer: bytes,
    });
    await enterPw('falsch-falsch', false);
    await page.waitForFunction(() =>
      /Falsches Passwort – oder die Datei ist beschädigt/.test(
        [...document.querySelectorAll('.sys-toast')].map((t) => t.textContent).join(' '),
      ),
    );
    await page.click('#vault-pw-cancel');
    assert.equal(await page.evaluate(() => localStorage.getItem('tp_places')), before);
  },
);

t(
  'Dokumente ohne Schlüssel sind nicht lesbar und werden beim Backup gemeldet statt still weggelassen',
  async () => {
    await open({
      ...FIXTURE(),
      tp_trips: JSON.stringify([
        { id: 'main', name: 'Japan' },
        { id: 'tx', name: 'X' },
      ]),
      'tp_trip_data:tx': JSON.stringify({ tp_tripname: 'X' }),
    });
    const r = await page.evaluate(async () => {
      await documentsFeature.sync.putTripDoc('jp26_documents_tx', {
        id: 'k1',
        title: 'Geheim',
        cat: 'other',
        kind: 'image',
        created: 1,
        blob: new Blob([new Uint8Array([9])], { type: 'image/png' }),
      });
      const ok = (await documentsFeature.sync.tripDocs('jp26_documents_tx')).docs.length;
      // Schlüssel weg (z. B. andere Browser-Installation): Inhalt bleibt verschlüsselt und unlesbar
      await new Promise((res, rej) => {
        const q = indexedDB.open('jp26_documents_tx');
        q.onsuccess = () => {
          const tx = q.result.transaction('keys', 'readwrite');
          tx.objectStore('keys').clear();
          tx.oncomplete = () => {
            q.result.close();
            res();
          };
          tx.onerror = rej;
        };
      });
      const after = await documentsFeature.sync.tripDocs('jp26_documents_tx');
      // Eine nie angelegte Reise erzeugt keine leere Datenbank
      const none = await documentsFeature.sync.tripDocs('jp26_documents_gibtsnicht');
      const dbs = indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name) : [];
      return {
        ok,
        after: [after.docs.length, after.unreadable],
        none: [none.docs.length, none.unreadable],
        created: dbs.includes('jp26_documents_gibtsnicht'),
      };
    });
    assert.deepEqual(r, { ok: 1, after: [0, 1], none: [0, 0], created: false });
    const dialogs = [];
    page.on('dialog', (d) => {
      dialogs.push(d.message());
      d.dismiss();
    });
    await go('view-settings', 'Einstellungen');
    await page.click('[data-expand="set-p-full"]');
    await page.click('#btnFullBackup');
    await page.waitForFunction(() => true);
    await page.waitForTimeout(300);
    assert.match(
      dialogs[0] || '',
      /1 Dokument\(e\) lassen sich auf diesem Gerät nicht entschlüsseln/,
    );
    assert.equal(
      await page.evaluate(() => !!document.getElementById('modal-vault-pw')?.open),
      false,
    ); // abgebrochen, kein Backup
  },
);

// Tagebuchfotos direkt in die Foto-Datenbank einer Reise legen (wie features/journalplus.js)
const seedPhotos = (dbName, recs) =>
  page.evaluate(
    ([name, list]) =>
      new Promise((res, rej) => {
        const q = indexedDB.open(name, 1);
        q.onupgradeneeded = () => q.result.createObjectStore('photos', { keyPath: 'id' });
        q.onsuccess = () => {
          const tx = q.result.transaction('photos', 'readwrite');
          list.forEach((r) =>
            tx.objectStore('photos').put({
              id: r.id,
              w: r.w,
              h: r.h,
              created: r.created,
              blob: new Blob([r.data], { type: 'image/jpeg' }),
              thumb: new Blob(['T' + r.data], { type: 'image/jpeg' }),
            }),
          );
          tx.oncomplete = () => {
            q.result.close();
            res();
          };
          tx.onerror = rej;
        };
        q.onerror = rej;
      }),
    [dbName, recs],
  );
const readPhotos = (dbName) =>
  page.evaluate(
    (name) =>
      new Promise((res, rej) => {
        const q = indexedDB.open(name, 1);
        q.onupgradeneeded = () => q.result.createObjectStore('photos', { keyPath: 'id' });
        q.onsuccess = () => {
          const r = q.result.transaction('photos').objectStore('photos').getAll();
          r.onsuccess = () => {
            q.result.close();
            Promise.all(
              r.result.map(async (x) => ({
                id: x.id,
                w: x.w,
                h: x.h,
                created: x.created,
                type: x.blob.type,
                data: await x.blob.text(),
                thumb: x.thumb ? await x.thumb.text() : null,
              })),
            ).then(res, rej);
          };
        };
        q.onerror = rej;
      }),
    dbName,
  );
const toasts = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('.sys-toast')].map((t) => t.textContent).join(' '),
  );

t(
  'Vollständiges Backup: Tagebuchfotos aller Reisen – verschlüsselt, geprüft, auf neuem Gerät zugeordnet, ohne Duplikate',
  async () => {
    const korea = {
      tp_tripname: 'Korea',
      tp_places: JSON.stringify([{ id: 1, name: 'Seoul', nights: 3 }]),
      tp_journal: JSON.stringify([
        { id: 'jk', date: '2027-05-01', text: 'Seoul', photos: ['pkorea001', 'pkorea002'] },
      ]),
    };
    const seed = {
      ...FIXTURE(),
      tp_trips: JSON.stringify([
        { id: 'main', name: 'Japan' },
        { id: 'tkorea', name: 'Korea' },
      ]),
      tp_active_trip: 'main',
      'tp_trip_data:tkorea': JSON.stringify(korea),
      tp_journal: JSON.stringify([
        { id: 'j1', date: day(1), text: 'Shibuya', photos: ['pjapan002', 'pjapan001'] },
        { id: 'j2', date: day(2), text: 'Ohne Foto', photos: [] },
      ]),
    };
    await open(seed);
    await seedPhotos('jp26_journal_photos', [
      { id: 'pjapan001', data: 'FOTOJAPAN-EINS', w: 1600, h: 1200, created: 111 },
      { id: 'pjapan002', data: 'FOTOJAPAN-ZWEI', w: 900, h: 1600, created: 222 },
    ]);
    await seedPhotos('jp26_journal_photos_tkorea', [
      { id: 'pkorea001', data: 'FOTOKOREA-EINS', w: 10, h: 20, created: 333 },
      { id: 'pkorea002', data: 'FOTOKOREA-ZWEI', w: 30, h: 40, created: 444 },
    ]);
    await go('view-settings', 'Einstellungen');
    const bytes = await saveFullBackup('backup-passwort');
    for (const secret of ['FOTOJAPAN', 'FOTOKOREA', 'Shibuya'])
      assert.equal(bytes.includes(Buffer.from(secret)), false, secret); // nichts im Klartext
    await page.waitForFunction(() =>
      /Vollständiges verschlüsseltes Backup erstellt: 2 Reisen, 0 Dokumente, 4 Fotos/.test(
        [...document.querySelectorAll('.sys-toast')].map((t) => t.textContent).join(' '),
      ),
    );
    assert.match(
      await page.locator('#backup-status').innerText(),
      /Vollständiges Backup: .*4 Fotos/,
    );
    await ctx.close();

    // Neues, leeres Gerät
    const restore = async () => {
      await go('view-settings', 'Einstellungen');
      await page.setInputFiles('#importFileInput', {
        name: 'x.tpbackup',
        mimeType: 'application/octet-stream',
        buffer: bytes,
      });
      const loaded = page.waitForEvent('load', { timeout: 20000 }); // App lädt nach der Wiederherstellung neu
      await enterPw('backup-passwort', false);
      await loaded;
      await page.waitForFunction(() => typeof switchView === 'function' && window.documentsFeature);
    };
    await open({ tp_onboarded: '1', tp_places: '[]', tp_acts: '[]', tp_plan: '[]' });
    const dialogs = [];
    page.on('dialog', (d) => {
      dialogs.push(d.message());
      d.accept();
    });
    await restore();
    assert.match(dialogs[0], /2 Reisen, 0 Dokumenten und 4 Tagebuchfotos/);
    const japan = await readPhotos('jp26_journal_photos'),
      kor = await readPhotos('jp26_journal_photos_tkorea');
    assert.deepEqual(
      japan.map((x) => [x.id, x.data, x.thumb, x.w, x.h, x.created, x.type]),
      [
        ['pjapan001', 'FOTOJAPAN-EINS', 'TFOTOJAPAN-EINS', 1600, 1200, 111, 'image/jpeg'],
        ['pjapan002', 'FOTOJAPAN-ZWEI', 'TFOTOJAPAN-ZWEI', 900, 1600, 222, 'image/jpeg'],
      ],
    );
    assert.deepEqual(
      kor.map((x) => [x.id, x.data]),
      [
        ['pkorea001', 'FOTOKOREA-EINS'],
        ['pkorea002', 'FOTOKOREA-ZWEI'],
      ],
    );
    // Zuordnung und Reihenfolge der Fotos im Eintrag bleiben
    assert.deepEqual(await page.evaluate(() => journal.map((e) => [e.id, e.photos])), [
      ['j1', ['pjapan002', 'pjapan001']],
      ['j2', []],
    ]);
    assert.deepEqual(
      JSON.parse(
        JSON.parse(await page.evaluate(() => localStorage.getItem('tp_trip_data:tkorea')))
          .tp_journal,
      )[0].photos,
      ['pkorea001', 'pkorea002'],
    );

    // Wiederholter Import: keine doppelten Fotos, Reisen oder Dokumente
    await restore();
    assert.equal((await readPhotos('jp26_journal_photos')).length, 2);
    assert.equal((await readPhotos('jp26_journal_photos_tkorea')).length, 2);
    assert.equal(await page.evaluate(() => tripsLoad().length), 2);

    // Gleiche ID, anderer Inhalt: das vorhandene Foto bleibt, das aus dem Backup bekommt eine neue ID
    await seedPhotos('jp26_journal_photos', [
      { id: 'pjapan001', data: 'ANDERES-FOTO', w: 1, h: 1, created: 1 },
    ]);
    await restore();
    const after = await readPhotos('jp26_journal_photos');
    assert.equal(after.length, 3);
    assert.ok(after.some((x) => x.id === 'pjapan001' && x.data === 'ANDERES-FOTO'));
    const moved = after.find((x) => x.data === 'FOTOJAPAN-EINS');
    assert.notEqual(moved.id, 'pjapan001');
    assert.deepEqual(await page.evaluate(() => journal[0].photos), ['pjapan002', moved.id]);
    assert.deepEqual(errors, []);
  },
);

t(
  'Vollständiges Backup: fehlende oder beschädigte Fotos – nicht als vollständig gemeldet, beim Import verständlicher Fehler',
  async () => {
    await open({
      ...FIXTURE(),
      tp_journal: JSON.stringify([
        { id: 'j1', date: day(1), text: 'x', photos: ['pda0000001', 'pfehlt0001'] },
      ]),
    });
    await seedPhotos('jp26_journal_photos', [
      { id: 'pda0000001', data: 'DA', w: 1, h: 1, created: 1 },
    ]);
    const dialogs = [];
    page.on('dialog', (d) => {
      dialogs.push(d.message());
      d.accept();
    });
    await go('view-settings', 'Einstellungen');
    const dl = page.waitForEvent('download');
    await page.click('[data-expand="set-p-full"]');
    await page.click('#btnFullBackup');
    await enterPw('backup-passwort', true);
    await dl;
    assert.match(dialogs[0], /1 Tagebuchfoto\(s\) sind auf diesem Gerät beschädigt oder fehlen/);
    await page.waitForFunction(() =>
      /Backup erstellt, aber NICHT vollständig: .*1 Foto.*1 Foto\(s\) beschädigt\/fehlend/.test(
        [...document.querySelectorAll('.sys-toast')].map((t) => t.textContent).join(' '),
      ),
    );
    assert.match(await page.locator('#backup-status').innerText(), /Letztes Backup UNVOLLSTÄNDIG/);

    // Backup, in dem ein Foto nicht zu seiner Prüfsumme passt: übersprungen und gemeldet, der Rest kommt an
    const bytes = Buffer.from(
      await page.evaluate(async () => {
        const ph = (id, txt, sha) => ({
          id,
          blob: new Blob([txt], { type: 'image/jpeg' }),
          thumb: null,
          w: 1,
          h: 1,
          created: 1,
          sha,
        });
        const good = ph('pgut000001', 'GUT'),
          bad = ph('pkaputt001', 'KAPUTT', 'ff'.repeat(32));
        const data = {
          tp_places: localStorage.getItem('tp_places'),
          tp_journal: JSON.stringify([
            { id: 'j9', text: 'y', photos: ['pgut000001', 'pkaputt001'] },
          ]),
        };
        const blob = await tripVault.buildBackup(
          'richtig-richtig',
          {
            app: 'trip-planer',
            format: 3,
            data,
            activeTrip: 'main',
            trips: [{ id: 'main', name: 'A', data }],
            docTrips: [],
            photoTrips: ['main', 'main'],
          },
          [],
          [good, bad],
        );
        return [...new Uint8Array(await blob.arrayBuffer())];
      }),
    );
    dialogs.length = 0;
    await page.setInputFiles('#importFileInput', {
      name: 'x.tpbackup',
      mimeType: 'application/octet-stream',
      buffer: bytes,
    });
    const loaded = page.waitForEvent('load', { timeout: 20000 });
    await enterPw('richtig-richtig', false);
    await page.waitForFunction(() =>
      /1 von 2 Foto\(s\) konnten nicht übernommen werden/.test(
        [...document.querySelectorAll('.sys-toast')].map((t) => t.textContent).join(' '),
      ),
    );
    assert.match(dialogs[0], /1 Foto\(s\) im Backup sind beschädigt und werden übersprungen/);
    await loaded;
    await page.waitForFunction(() => typeof switchView === 'function' && window.documentsFeature);
    const ids = (await readPhotos('jp26_journal_photos')).map((x) => x.id).sort();
    assert.deepEqual(ids, ['pda0000001', 'pgut000001']); // vorhandenes Foto bleibt, beschädigtes nicht übernommen
  },
);

t(
  'Vollständiges Backup: ältere Formate (1 und 2) lassen sich weiter wiederherstellen',
  async () => {
    await open({ tp_onboarded: '1', tp_places: '[]', tp_acts: '[]', tp_plan: '[]' });
    page.on('dialog', (d) => d.accept());
    const make = (fmt) =>
      page.evaluate(async (fmt) => {
        const doc = {
          id: 'alt' + fmt,
          title: 'Alt ' + fmt,
          cat: 'other',
          kind: 'image',
          created: 1,
          blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
        };
        const data = {
          tp_tripname: 'Alt' + fmt,
          tp_places: JSON.stringify([{ id: 1, name: 'Format' + fmt, nights: 1 }]),
        };
        const payload =
          fmt === 1
            ? { app: 'trip-planer', label: 'alt', data }
            : {
                app: 'trip-planer',
                format: 2,
                data,
                activeTrip: 'main',
                trips: [{ id: 'main', name: 'Alt', data }],
                docTrips: ['main'],
              };
        return [
          ...new Uint8Array(
            await (await tripVault.buildBackup('richtig-richtig', payload, [doc])).arrayBuffer(),
          ),
        ];
      }, fmt);
    for (const fmt of [2, 1]) {
      const bytes = Buffer.from(await make(fmt));
      await go('view-settings', 'Einstellungen');
      await page.setInputFiles('#importFileInput', {
        name: 'x.tpbackup',
        mimeType: 'application/octet-stream',
        buffer: bytes,
      });
      await enterPw('richtig-richtig', false);
      await page.waitForFunction(
        (f) => new RegExp('Format' + f).test(localStorage.getItem('tp_places') || ''),
        fmt,
      );
      await page.waitForTimeout(1200);
      await page.waitForFunction(() => typeof switchView === 'function' && window.documentsFeature);
      assert.ok(
        (
          await page.evaluate(async () => (await documentsFeature.sync.all()).map((d) => d.title))
        ).includes('Alt ' + fmt),
      );
    }
  },
);

// ─── Google Drive: Dokumente aller Reisen ───────────────────────────────────
async function driveWithVault(seed) {
  const drive = fakeDrive(),
    calls = [];
  let fail = null;
  await open(seed);
  await page.route(/^https:\/\/www\.googleapis\.com\//, (r) => {
    const req = r.request(),
      u = new URL(req.url());
    if (req.method() !== 'OPTIONS') calls.push(req.method() + ' ' + u.pathname);
    if (fail && req.method() !== 'OPTIONS') {
      const f = fail(req, u);
      if (f === 'abort') return r.abort();
      if (f)
        return r.fulfill({
          status: f,
          headers: { 'access-control-allow-origin': '*' },
          body: '{}',
        });
    }
    return drive.handle(r);
  });
  await page.evaluate(() => {
    localStorage.setItem('tp_sync_token', JSON.stringify({ token: 't', exp: Date.now() + 3600e3 }));
    localStorage.setItem('tp_sync_meta', JSON.stringify({ enabled: true }));
    TripPlannerSync._setRetryBase(5);
  });
  return {
    drive,
    calls,
    setFail: (f) => {
      fail = f;
    },
  };
}
const twoTrips = () => ({
  ...FIXTURE(),
  tp_trips: JSON.stringify([
    { id: 'main', name: 'Japan' },
    { id: 'tkorea', name: 'Korea' },
  ]),
  tp_active_trip: 'main',
  'tp_trip_data:tkorea': JSON.stringify({
    tp_tripname: 'Korea',
    tp_places: JSON.stringify([{ id: 1, name: 'Seoul', nights: 2 }]),
  }),
});
const addDocs = () =>
  page.evaluate(async () => {
    const mk = (id, title) => ({
      id,
      title,
      cat: 'other',
      kind: 'image',
      created: 1,
      blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
    });
    await documentsFeature.sync.put(mk('dj1', 'Pass Japan Geheim'));
    await documentsFeature.sync.putTripDoc(
      'jp26_documents_tkorea',
      mk('dk1', 'Visum Korea Geheim'),
    );
  });

t(
  'Drive: Dokumente aller Reisen – auch nicht geöffneter – verschlüsselt, kein Doppel-Upload, Änderungen übertragen',
  async () => {
    const { drive, calls } = await driveWithVault(twoTrips());
    await addDocs();
    // Ohne Tresor: kein Dokument geht nach Drive
    await page.evaluate(() => TripPlannerSync.syncNow());
    assert.deepEqual(await page.evaluate(() => TripPlannerSync.syncDocs()), { skipped: 'nokey' });
    assert.equal(
      [...drive.files.values()].some((f) => f.name.startsWith('tp-doc-')),
      false,
    );
    assert.equal(await page.evaluate(() => TripPlannerSync.status().state), 'nokey');
    // Tresor einrichten, dann abgleichen
    const setup = page.evaluate(() => TripPlannerSync.setupVault());
    await enterPw('korrekt-pferd-batterie', true);
    await setup;
    await page.evaluate(() => TripPlannerSync.syncNow());
    const r = await page.evaluate(() => TripPlannerSync.syncDocs());
    assert.equal(r.up, 2);
    assert.equal(r.trips, 2);
    const names = [...drive.files.values()].map((f) => f.name);
    assert.ok(
      names.includes('tp-doc-main-dj1.bin') && names.includes('tp-doc-tkorea-dk1.bin'),
      names.join(),
    );
    for (const f of drive.files.values())
      for (const secret of ['Geheim', 'Seoul'])
        assert.equal(f.body.includes(Buffer.from(secret)), false, f.name + ' ' + secret);
    assert.ok(
      names.includes('trip-planer-tkorea.json'),
      'Reisedaten der nicht geöffneten Reise hochgeladen',
    );
    const st = await page.evaluate(() => TripPlannerSync.status());
    assert.equal(st.state, 'ok');
    assert.match(st.text, /Vollständig synchronisiert: 2 Reisen, 2 Dokumente verschlüsselt/);
    // Wiederholter Abgleich: nichts wird erneut hochgeladen
    const before = calls.filter((c) => c.startsWith('PATCH') || c.startsWith('POST')).length;
    assert.deepEqual(
      await page.evaluate(() => TripPlannerSync.syncDocs().then((x) => [x.up, x.down])),
      [0, 0],
    );
    assert.equal(calls.filter((c) => c.startsWith('PATCH') || c.startsWith('POST')).length, before);
    // Geändertes Dokument der nicht geöffneten Reise: neue Version wird übertragen
    await page.evaluate(async () => {
      const d = (await documentsFeature.sync.tripDocs('jp26_documents_tkorea')).docs[0];
      await documentsFeature.sync.putTripDoc(
        'jp26_documents_tkorea',
        Object.assign({}, d, { title: 'Visum Korea neu' }),
      );
    });
    assert.equal(await page.evaluate(() => TripPlannerSync.syncDocs().then((x) => x.up)), 1);
    assert.equal(
      [...drive.files.values()].filter((f) => f.name.startsWith('tp-doc-')).length,
      2,
      'keine Duplikate in Drive',
    );
    assert.deepEqual(errors, []);
  },
);

t(
  'Drive: Netzabbruch und fehlgeschlagener Upload – Status nicht vollständig, nächster Lauf setzt fort; 503 wird wiederholt',
  async () => {
    const { drive, calls, setFail } = await driveWithVault(twoTrips());
    await addDocs();
    const setup = page.evaluate(() => TripPlannerSync.setupVault());
    await enterPw('korrekt-pferd-batterie', true);
    await setup;
    await page.evaluate(() => TripPlannerSync.syncNow());
    // Upload der Korea-Datei scheitert dauerhaft (Netz weg) → nicht vollständig
    let created = 0;
    setFail((req, u) => {
      if (req.method() === 'POST' && /tp-doc-tkorea/.test(req.postData() || '')) return 'abort';
      return null;
    });
    const r1 = await page.evaluate(() => TripPlannerSync.syncDocs());
    assert.equal(r1.up, 1);
    assert.equal(r1.pending + r1.failed, 1);
    const st1 = await page.evaluate(() => TripPlannerSync.status());
    assert.notEqual(st1.state, 'ok');
    assert.match(st1.text, /1 Dokument\(e\)/);
    // Netz wieder da, aber erst 503: wird wiederholt; bereits übertragenes Japan-Dokument nicht erneut
    setFail((req, u) => {
      if (req.method() === 'POST' && /tp-doc-tkorea/.test(req.postData() || '') && !created++)
        return 503;
      return null;
    });
    const patchesBefore = calls.filter((c) => c.startsWith('PATCH /upload')).length;
    const r2 = await page.evaluate(() => TripPlannerSync.syncDocs());
    assert.deepEqual([r2.up, r2.failed, r2.pending], [1, 0, 0]);
    assert.equal(
      calls.filter((c) => c.startsWith('PATCH /upload')).length - patchesBefore,
      1,
      'nur das fehlende Dokument hochgeladen',
    );
    assert.equal(await page.evaluate(() => TripPlannerSync.status().state), 'ok');
    // Dauerhafter Serverfehler: Status „fehlgeschlagen“, nicht vollständig
    await page.evaluate(async () => {
      const d = (await documentsFeature.sync.tripDocs('jp26_documents_tkorea')).docs[0];
      await documentsFeature.sync.putTripDoc(
        'jp26_documents_tkorea',
        Object.assign({}, d, { title: 'Neu' }),
      );
    });
    setFail((req) => (req.method() === 'PATCH' ? 500 : null));
    const r3 = await page.evaluate(() => TripPlannerSync.syncDocs());
    assert.equal(r3.failed, 1);
    const st3 = await page.evaluate(() => TripPlannerSync.status());
    assert.equal(st3.state, 'error');
    assert.match(st3.text, /Fehlgeschlagen: 1 Dokument\(e\) nicht übertragen \(Korea\)/);
    assert.equal([...drive.files.values()].filter((f) => f.name.startsWith('tp-doc-')).length, 2);
  },
);

t(
  'Drive: Löschungen nur ohne Konflikt – in der Cloud gelöscht, hier geändert: bleibt und wird wieder hochgeladen',
  async () => {
    const { drive } = await driveWithVault(twoTrips());
    await addDocs();
    const setup = page.evaluate(() => TripPlannerSync.setupVault());
    await enterPw('korrekt-pferd-batterie', true);
    await setup;
    await page.evaluate(() => TripPlannerSync.syncNow());
    await page.evaluate(() => TripPlannerSync.syncDocs());
    // Anderes Gerät löscht das Korea-Dokument, hier wurde es inzwischen umbenannt
    for (const [id, f] of drive.files)
      if (f.name === 'tp-doc-tkorea-dk1.bin') drive.files.delete(id);
    await page.evaluate(async () => {
      const d = (await documentsFeature.sync.tripDocs('jp26_documents_tkorea')).docs[0];
      await documentsFeature.sync.putTripDoc(
        'jp26_documents_tkorea',
        Object.assign({}, d, { title: 'Umbenannt' }),
      );
    });
    await page.evaluate(() => TripPlannerSync.syncDocs());
    assert.deepEqual(
      await page.evaluate(async () =>
        (await documentsFeature.sync.tripDocs('jp26_documents_tkorea')).docs.map((d) => d.title),
      ),
      ['Umbenannt'],
    );
    assert.ok([...drive.files.values()].some((f) => f.name === 'tp-doc-tkorea-dk1.bin'));
    // Ohne lokale Änderung wird eine Löschung in der Cloud übernommen
    for (const [id, f] of drive.files) if (f.name === 'tp-doc-main-dj1.bin') drive.files.delete(id);
    await page.evaluate(() => TripPlannerSync.syncDocs());
    assert.deepEqual(
      await page.evaluate(async () => (await documentsFeature.sync.all()).map((d) => d.id)),
      [],
    );
  },
);

t('Cloud-Sync: Status zeigt aus, ausstehend, fehlgeschlagen und erfolgreich', async () => {
  await open();
  const s = await page.evaluate(() => {
    const set = (m) => localStorage.setItem('tp_sync_meta', JSON.stringify(m));
    const out = [];
    set({});
    out.push(TripPlannerSync.status().state);
    set({ enabled: true });
    out.push(TripPlannerSync.status().state);
    set({ enabled: true, lastSync: new Date().toISOString(), lastError: 'Netzwerkfehler' });
    out.push(TripPlannerSync.status().text);
    set({ enabled: true, lastSync: new Date().toISOString(), syncedHash: { main: 'alt' } });
    out.push(TripPlannerSync.status().state);
    return out;
  });
  assert.deepEqual(s.slice(0, 2), ['off', 'pending']);
  assert.match(s[2], /^Fehlgeschlagen: Netzwerkfehler · zuletzt erfolgreich/);
  assert.equal(s[3], 'pending');
});

t(
  'Aktivitätenliste: unveränderte Karten bleiben beim Neuzeichnen erhalten, geänderte werden neu gebaut',
  async () => {
    await open();
    await go('view-activities', 'Aktivitäten');
    await page.evaluate(() => setFilter('Tokio'));
    await page.locator('#activitiesList [data-act-id="11"] .btn-plan-act').waitFor();
    // Markieren, Menü aufklappen, dann neu zeichnen
    await page.evaluate(() => {
      document.querySelector('#activitiesList [data-act-id="11"]')._mark = 1;
      document.querySelector('#activitiesList [data-act-id="12"]')._mark = 2;
      document.querySelector('#activitiesList [data-act-id="11"] .act-more').open = true;
      renderActs();
    });
    const r = await page.evaluate(() => ({
      same: document.querySelector('#activitiesList [data-act-id="11"]')._mark === 1,
      open: document.querySelector('#activitiesList [data-act-id="11"] .act-more').open,
    }));
    assert.ok(r.same, 'Karte wiederverwendet');
    assert.ok(r.open, 'aufgeklapptes Menü bleibt offen');
    // Inhalt ändert sich → nur diese Karte neu
    await page.evaluate(() => {
      acts.find((a) => a.id === 12).desc = 'Neue Kurzinfo';
      renderActs();
    });
    const r2 = await page.evaluate(() => ({
      rebuilt: document.querySelector('#activitiesList [data-act-id="12"]')._mark === undefined,
      text: document.querySelector('#activitiesList [data-act-id="12"] .act-desc').textContent,
      keep: document.querySelector('#activitiesList [data-act-id="11"]')._mark === 1,
    }));
    assert.ok(r2.rebuilt && r2.keep);
    assert.equal(r2.text, 'Neue Kurzinfo');
    // Start/Tagesplan werden im Hintergrund nicht mitgezeichnet, aber beim Öffnen aktuell
    await page.evaluate(() => {
      acts.find((a) => a.id === 11).title = 'Senso-ji Neu';
      renderActs();
    });
    await go('view-dayplan', 'Tagesplan');
    await pickDay(day(3));
    assert.match(await dayCard(day(3)).innerText(), /Senso-ji Neu/);
    assert.deepEqual(errors, []);
  },
);

t(
  'Start wartet nicht auf Karte und seltene Module; Karte und Modul-Knöpfe gehen trotzdem sofort',
  async () => {
    let release;
    const gate = new Promise((r) => {
      release = r;
    });
    await open(FIXTURE(), {
      waitLazy: false,
      beforeGoto: (p) =>
        p.route(/vendor\/leaflet\/leaflet\.js|features\/share\.js/, async (r) => {
          await gate;
          r.continue();
        }),
    });
    // Erstes Bild steht, obwohl Leaflet und share.js noch hängen
    assert.equal(await page.locator('#homeHeadline').innerText(), 'Noch 2 Tage');
    assert.equal(
      await page.evaluate(
        () => typeof L === 'undefined' && !window.featureShare && !window.lazyLoaded,
      ),
      true,
    );
    // Knopf eines noch nicht geladenen Moduls: wird nach dem Laden ausgeführt statt ins Leere zu laufen
    await page.evaluate(() => runDataHandler('featureShare.open()', document.body));
    await page.evaluate(() => switchView('view-map', 'Karte & Route'));
    release();
    await page.waitForFunction(
      () => window.lazyLoaded === true && map && document.querySelector('#map.leaflet-container'),
    );
    await page.waitForFunction(() => document.querySelector('dialog[open]'), null, {
      timeout: 5000,
    });
    assert.deepEqual(errors, []);
  },
);

t(
  'Mein Standort: Ausflüge erscheinen trotz größerer Entfernung (Ausflugs-Umkreis statt 15 km)',
  async () => {
    const seed = FIXTURE();
    seed.tp_acts = JSON.stringify([
      ...JSON.parse(seed.tp_acts),
      {
        id: 61,
        topPlace: 'Tokio',
        type: '🏔️ Ausflug',
        title: 'Kamakura',
        desc: 'Ausflug',
        lat: 35.3192,
        lng: 139.5467,
      },
      {
        id: 62,
        topPlace: 'Tokio',
        type: '🏯 Sehenswürdigkeit',
        title: 'Weit weg',
        desc: 'x',
        lat: 35.3192,
        lng: 139.5467,
      },
      {
        id: 63,
        topPlace: 'Tokio',
        type: '🏔️ Ausflug',
        title: 'Zu weit',
        desc: 'x',
        lat: 33.0,
        lng: 135.0,
      },
    ]);
    await open(seed);
    await go('view-activities', 'Aktivitäten');
    await page.evaluate(() => {
      userLocation = { lat: 35.6812, lng: 139.7671 };
      setFilter('__here__');
      useType('🏔️ Ausflug');
    });
    const txt = await page.locator('#activitiesList').innerText();
    assert.match(txt, /Kamakura/); // ~45 km: als Ausflug sichtbar
    assert.doesNotMatch(txt, /Zu weit/); // über 200 km
    await page.evaluate(() => useType('Alle'));
    assert.doesNotMatch(await page.locator('#activitiesList').innerText(), /Weit weg/); // normale Orte bleiben bei 15 km
    assert.deepEqual(errors, []);
  },
);

t(
  'Stufe 1: Ausgabe schnell erfassen – Betrag zuerst, Kategorie „Essen“, Ort = aktuelle Station',
  async () => {
    const seed = FIXTURE();
    seed.tp_start = day(-1); // Reise läuft: heute in Tokio
    await open(seed);
    await go('view-budget', 'Reisekosten');
    await page.evaluate(() => openBudgetModal());
    await page.waitForFunction(() => document.activeElement?.id === 'b-amount');
    assert.equal(await page.locator('#b-cat').inputValue(), 'Essen');
    assert.match(await page.locator('#b-place').inputValue(), /Tokio/);
    await page.click('#b-cat-chips [data-cat="Transport"]');
    await page.keyboard.type('1200');
    await page.keyboard.press('Enter');
    const e = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('tp_budget')).entries.at(-1),
    );
    assert.equal(e.cat, 'Transport');
    assert.match(e.place, /Tokio/);
    assert.equal(await page.evaluate(() => localStorage.getItem('tp_budget_lastcat')), 'Transport');
  },
);

t(
  'Stufe 1: Tagesplan springt zu „Heute“, vergangene Tage eingeklappt; Notfall-Ausweis oben; Einstellungen „Erweitert“ zu',
  async () => {
    const seed = FIXTURE();
    seed.tp_start = day(-2);
    seed.tp_plan = JSON.stringify([
      { id: 1, day: day(-1), city: 'Tokio', text: 'Gestern', dayOrder: 0 },
      { id: 2, day: day(0), city: 'Tokio', text: 'Heute los', dayOrder: 0 },
    ]);
    await open(seed);
    await go('view-dayplan', 'Tagesplan');
    // Heute ist gewählt; vergangene Tage stehen gedimmt in der Tagesleiste, ihr Inhalt erst nach Antippen
    assert.match(
      await page.locator('#dayPlanList .dayplan-card.is-today h3').innerText(),
      /^Heute · 1 Punkt/,
    );
    assert.match(await dayCard(day(0)).innerText(), /Heute los/);
    assert.equal(await page.locator('#dayPlanList .dp-d.today').getAttribute('data-day'), day(0));
    assert.deepEqual(
      await page.locator('#dayPlanList .dp-d.past').evaluateAll((b) => b.map((x) => x.dataset.day)),
      [day(-2), day(-1)],
    );
    assert.doesNotMatch(await page.locator('#dayPlanList').innerText(), /Gestern/);
    await pickDay(day(-1));
    assert.match(await dayCard(day(-1)).innerText(), /Gestern/);
    await go('view-emergency', 'Notfall');
    const order = await page.locator('#emergencyContent .home-card-title').allInnerTexts();
    assert.ok(
      order.indexOf('Mein Notfall-Ausweis') < order.indexOf('Wichtige Nummern'),
      JSON.stringify(order),
    );
    await go('view-settings', 'Einstellungen');
    // „Erweitert“: eigene Schlüssel liegen in einem zugeklappten Abschnitt
    assert.equal(
      await page.locator('[data-expand="set-p-keys"]').getAttribute('aria-expanded'),
      'false',
    );
    assert.equal(await page.locator('#key-google').isVisible(), false);
    await page.click('[data-expand="set-p-keys"]');
    await page.locator('#key-google').waitFor({ state: 'visible' });
  },
);

t('Stufe 1: Route offline – Hinweis mit „Trotzdem öffnen“ statt Fehlerseite', async () => {
  await open();
  await page.evaluate(() => {
    window.__opened = [];
    window.open = (u) => {
      window.__opened.push(u);
      return null;
    };
  });
  await ctx.setOffline(true);
  await page.evaluate(() => openNav('https://www.google.com/maps/dir/?api=1&destination=1,2'));
  assert.equal(await page.evaluate(() => window.__opened.length), 0);
  await page.locator('#toast .toast-action', { hasText: 'Trotzdem öffnen' }).click();
  assert.equal(await page.evaluate(() => window.__opened.length), 1);
  await ctx.setOffline(false);
});

t(
  'Android-App: prüft beim Start still auf eine neue Version – Hinweis nur, wenn es eine gibt',
  async () => {
    for (const [tag, expectToast] of [
      ['v99999', true],
      [null, false],
    ]) {
      ctx = await browser.newContext({
        serviceWorkers: 'block',
        viewport: { width: 390, height: 844 },
        locale: 'de-DE',
      });
      page = await ctx.newPage();
      let asked = 0;
      await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
        if (/api\.github\.com\/repos\/.*\/releases\/latest/.test(r.request().url())) {
          asked++;
          return r.fulfill({
            contentType: 'application/json',
            headers: { 'access-control-allow-origin': '*' },
            body: JSON.stringify({
              tag_name: tag || 'v1',
              assets: [{ name: 'app.apk', browser_download_url: 'https://example.org/app.apk' }],
            }),
          });
        }
        return r.abort();
      });
      await page.addInitScript((s) => {
        window.Capacitor = {
          isNativePlatform: () => true,
          nativePromise: () => Promise.resolve({}),
          Plugins: {},
        };
        if (localStorage.getItem('__seeded')) return;
        localStorage.setItem('__seeded', '1');
        Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, v));
        sessionStorage.setItem('tp_crawled_session', '1');
      }, FIXTURE());
      await page.goto(base + 'index.html');
      await page.waitForFunction(() => typeof switchView === 'function');
      await page.waitForTimeout(800);
      assert.equal(asked, 1, 'beim Start einmal gefragt');
      assert.equal(await page.locator('#updateToast').count(), expectToast ? 1 : 0);
      if (expectToast) {
        // per Tastatur bedienbar: Rolle Knopf, im Tab-Ablauf
        assert.equal(await page.getAttribute('#updateToast', 'role'), 'button');
        assert.equal(await page.getAttribute('#updateToast', 'tabindex'), '0');
      }
      assert.doesNotMatch(
        await page.evaluate(() =>
          [...document.querySelectorAll('.sys-toast')].map((t) => t.textContent).join('|'),
        ),
        /aktuellsten Version/,
      );
      await ctx.close();
      ctx = null;
    }
  },
);

t('Aktivitätskarte: Route, Einplanen und „⋯“ – Einplanen setzt Tag und Uhrzeit', async () => {
  const seed = FIXTURE();
  seed.tp_acts = JSON.stringify([
    ...JSON.parse(seed.tp_acts),
    {
      id: 14,
      topPlace: 'Tokio',
      type: '🏯 Sehenswürdigkeit',
      title: 'Meiji-Schrein',
      desc: 'Schrein',
      lat: 35.676,
      lng: 139.699,
    },
  ]);
  await open(seed);
  await go('view-activities', 'Aktivitäten');
  await page.evaluate(() => setFilter(clean(acts.find((x) => x.id === 13).topPlace)));
  const card = page.locator('#activitiesList [data-act-id="13"]');
  await card.locator('.btn-plan-act').waitFor(); // Liste kann gerade neu aufgebaut werden
  // sichtbar nur drei Bedienelemente (kein Herz mehr), kein Löschen mehr im Menü
  const visible = await card
    .locator('.act-btns > button, .act-btns > details > summary')
    .evaluateAll((els) => els.filter((e) => e.offsetParent).length);
  assert.equal(visible, 3);
  await card.locator('.act-more > summary').click();
  assert.equal(await card.locator('.act-menu-del').count(), 0);
  await page.mouse.click(5, 300); // außerhalb schließt das Menü
  assert.equal(await card.locator('.act-more').evaluate((d) => d.open), false);
  // Einplanen: Kyoto-Tag wählen; keine Uhrzeit, kein Aufenthalt
  await card.locator('.btn-plan-act').click();
  await page.locator('#modal-actday[open]').waitFor();
  await page.locator('#actday-days [data-day]').nth(1).click();
  assert.equal(
    await page.locator('#modal-actday input[type=time], #modal-actday select').count(),
    0,
  );
  assert.doesNotMatch(await page.locator('#modal-actday').innerText(), /Uhrzeit|Aufenthalt/);
  await page.click('#actday-save');
  const a = await page.evaluate(() => acts.find((x) => x.id === 13));
  assert.equal(a.favorite, true);
  assert.ok(a.day);
  assert.match(
    await page.locator('#activitiesList [data-act-id="13"] .btn-plan-act').innerText(),
    /^\s*\d+\.\d+\.\s*$/,
  );
  // Aus dem Plan nehmen: weder Tag noch Merken bleibt
  await page.locator('#activitiesList [data-act-id="13"] .btn-plan-act').click();
  await page.locator('#modal-actday[open]').waitFor();
  await page.click('#actday-remove');
  assert.deepEqual(
    await page.evaluate(() => {
      const x = acts.find((x) => x.id === 13);
      return [x.favorite, x.day || ''];
    }),
    [false, ''],
  );
  assert.deepEqual(errors, []);
});

t('Tagesplan-Zeile: Haken, Bild, Titel, Navigation und „⋯“ – Rest im Menü', async () => {
  const seed = FIXTURE();
  seed.tp_plan = JSON.stringify([
    { id: 501, day: day(3), city: 'Tokio', text: 'Tokyo Tower', dayOrder: 5, done: false },
  ]);
  await open(seed);
  await go('view-dayplan', 'Tagesplan');
  await pickDay(day(3));
  const row = page.locator('#dayPlanList .dayplan-item', { hasText: 'Senso-ji' }).first();
  assert.equal(await row.locator('.dayplan-thumb').count(), 1);
  assert.doesNotMatch(await row.innerText(), /\d\d:\d\d/); // Uhrzeit aus dem alten Datensatz bleibt verborgen
  const visible = await row
    .locator('button:not(.lv-row), select, summary')
    .evaluateAll(
      (els) =>
        els.filter((e) => e.offsetParent && !e.closest('details:not([open]) .att-menu-list'))
          .length,
    );
  assert.equal(visible, 3, 'nur Navigation, ⋯ und Griff');
  assert.equal(await row.locator('.lv-row').count(), 1, 'eine Zeile für den Weg');
  assert.equal(await row.locator('.dayplan-day-select').count(), 0);
  await row.locator('.dayplan-more > summary').click();
  await row.locator('.dp-down').click();
  const titles = await page
    .locator('#dayPlanList .dayplan-card')
    .first()
    .locator('.dayplan-item-title')
    .allInnerTexts();
  assert.deepEqual(titles.slice(0, 2), ['Tokyo Tower', 'Senso-ji Tempel']);
  // Favorit ohne Tag: Knopf „Einplanen“ statt Auswahlliste
  const loose = page.locator('#dayPlanList .dayplan-item', { hasText: 'Fushimi Inari' });
  await loose.locator('.dayplan-plan').click();
  await page.locator('#modal-actday[open]').waitFor();
  assert.deepEqual(errors, []);
});

t('Start während der Reise: „Heute“ statt Statistik, aktuelle Station bleibt', async () => {
  const seed = FIXTURE();
  seed.tp_start = day(-3);
  await open(seed);
  assert.equal(await page.locator('#homeToday').isVisible(), true);
  assert.equal(await page.locator('#homeStats').isHidden(), true);
  assert.match(await page.locator('#homeNext').innerText(), /Tokio/);
  assert.deepEqual(errors, []);
});

t('Hotelbuchung unter Dokumente: Station über das Anreisedatum gefunden', async () => {
  await open();
  const r = await page.evaluate(() => {
    const i = 1,
      cd = computedData[i];
    const pick = (a, b) => window.bookingRead.stationForStay(a, b)?.id ?? null;
    return {
      id: places[i].id,
      exact: pick(cd.isoStart, cd.isoEnd),
      none: pick('1999-01-01', ''),
      empty: pick('', ''),
    };
  });
  assert.equal(r.exact, r.id);
  assert.equal(r.none, null);
  assert.equal(r.empty, null);
  assert.equal(await page.evaluate(() => typeof window.documentsFeature.setRef), 'function');
  assert.deepEqual(errors, []);
});

t('Mietwagen: in alle Etappen bis zur Rückgabe eingetragen', async () => {
  await open();
  const r = await page.evaluate(() => {
    places.forEach((p) => {
      p.transport = '';
      p.transit = null;
    });
    const v = { train: 'Note e-POWER', seat: 'Nr. 1', note: 'Rückgabe: Bahnhof' };
    const ref = 'leg:' + places[1].id;
    const none = window.bookingRead.spreadRental(ref, v, '', computedData[1].isoStart);
    const n = window.bookingRead.spreadRental(ref, v, '', computedData[2].isoStart);
    const res = { none, n, train: places[2].transit?.train, mode: places[2].transport };
    places[2].transit = null;
    places[2].transport = 'Zug';
    res.train2 = window.bookingRead.spreadRental(ref, v, '', computedData[2].isoStart);
    return res;
  });
  assert.equal(r.none, 0);
  assert.equal(r.n, 1);
  assert.equal(r.train, 'Note e-POWER');
  assert.equal(r.mode, 'Mietwagen');
  assert.equal(r.train2, 0);
  assert.deepEqual(errors, []);
});

t('Stationen: offene Unterkunft und offener Transport in der Akzentfarbe', async () => {
  await open();
  await page.evaluate(() => {
    places[1].hotel = '';
    places[1].transport = 'Ausstehend';
    places[2].hotel = 'Hotel X';
    places[2].transport = 'Zug';
    saveData();
    renderPlaces();
  });
  const r = await page.evaluate(() => {
    const open = [...document.querySelectorAll('#placesList .is-open')].map((e) =>
      e.textContent.trim(),
    );
    const el = document.querySelector('#placesList .is-open');
    return {
      open,
      color: el && getComputedStyle(el).color,
      primary: getComputedStyle(document.documentElement).getPropertyValue('--primary').trim(),
    };
  });
  assert.ok(r.open.includes('Unterkunft offen'));
  assert.ok(r.open.includes('Transport offen'));
  // Verkehrsmittel gewählt, aber nichts gebucht → ebenfalls „Transport offen“; mit Buchung verschwindet es
  const booked = await page.evaluate(() => {
    places.forEach((p) => {
      if (p.transport === 'Ausstehend') p.transport = 'Zug';
      p.transit = null;
    });
    renderPlaces();
    const before = [
      ...document.querySelectorAll('#placesList .transit-leg:not(.is-past) .is-open'),
    ].filter((e) => e.textContent === 'Transport offen').length;
    places.forEach((p) => {
      p.transit = { train: 'Nozomi 1', dep: '09:00' };
    });
    renderPlaces();
    const after = [
      ...document.querySelectorAll('#placesList .transit-leg:not(.transit-leg--end) .is-open'),
    ].length;
    return { before, after };
  });
  assert.ok(booked.before >= 1);
  assert.equal(booked.after, 0);
  assert.equal(
    r.open.filter((x) => x === 'Unterkunft offen').length,
    1 + (await page.evaluate(() => places.filter((p, i) => i !== 1 && !p.hotel).length)),
  );
  assert.ok(r.color && r.color !== 'rgb(0, 0, 0)');
  assert.deepEqual(errors, []);
});

t(
  'Buchungsmail (.eml) an Unterkunft: strukturierte Daten im Prüfdialog, Mail als Text lesbar',
  async () => {
    await open();
    await go('view-places', 'Stationen');
    const card = page.locator('#placesList .place-card.station >> nth=0');
    await card.locator('.station-head').click();
    await card.locator('.att-add').click();
    await page.waitForFunction(() => document.getElementById('modal-doc').open);
    const eml = fs.readFileSync(new URL('../fixtures/bookings/booking-hotel.eml', import.meta.url));
    await page.setInputFiles('#docFileInput', {
      name: 'buchung.eml',
      mimeType: 'message/rfc822',
      buffer: eml,
    });
    await page.fill('#doc-title', 'Buchungsmail');
    await page.click('#docSaveBtn');
    const review = page.locator('#modal-booking-review');
    await review.locator('[data-br="ok"]').waitFor({ timeout: 15000 });
    assert.equal(await review.locator('#br-hotel').inputValue(), 'Hotel Sakura Sendai');
    assert.equal(await review.locator('#br-checkout').inputValue(), '11:00');
    assert.match(await review.innerText(), /Mail-Daten/);
    await review.locator('[data-br="ok"]').click();
    await page.waitForFunction(() => places[0].hotel === 'Hotel Sakura Sendai');
    const chip = page
      .locator('#placesList .place-card.station >> nth=0')
      .locator('.att-open[data-att-open]');
    await chip.click();
    await page.waitForFunction(() =>
      /Hotel Sakura Sendai/.test(
        document.querySelector('#docViewerPdf .doc-viewer-text')?.textContent || '',
      ),
    );
    assert.equal(await page.locator('#docViewerPdf script, #docViewerPdf table').count(), 0);
    assert.deepEqual(errors, []);
  },
);

t('Dokumente: Buchungstext einfügen statt Datei', async () => {
  await open();
  await page.evaluate(() => window.documentsFeature.openAdd());
  await page.waitForFunction(() => document.getElementById('modal-doc').open);
  await page.click('#docPasteBtn');
  assert.equal(await page.inputValue('#doc-title'), 'Buchungsmail');
  await page.fill('#docPasteText', 'Property name: Hotel Test Kyoto\nCheck-in: Wed, Dec 2, 2026');
  await page.click('#docSaveBtn');
  await page.waitForFunction(() => !document.getElementById('modal-doc').open);
  const kinds = await page.evaluate(async () =>
    (await window.documentsFeature.sync.all()).map((d) => d.kind),
  );
  assert.ok(kinds.includes('mail'));
  assert.deepEqual(errors, []);
});

t('Teilen an die App: geteilter Text und geteiltes PDF öffnen den Dokument-Dialog', async () => {
  await open();
  await page.evaluate(() =>
    window.documentsFeature.openShared({
      text: 'Property name: Hotel Test Kyoto',
      title: 'Ihre Buchung',
    }),
  );
  await page.waitForTimeout(500);
  await page.waitForFunction(() => document.getElementById('modal-doc').open);
  assert.equal(await page.inputValue('#doc-title'), 'Ihre Buchung');
  assert.equal(await page.inputValue('#docPasteText'), 'Property name: Hotel Test Kyoto');
  await page.evaluate(() => document.getElementById('modal-doc').close());
  await page.waitForTimeout(100); // close-Ereignis (setzt den Dialog zurück) abwarten
  const pdf = Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64');
  await page.evaluate(
    (d) =>
      window.documentsFeature.openShared({ name: 'beleg.pdf', mime: 'application/pdf', data: d }),
    pdf,
  );
  await page.waitForFunction(
    () => document.getElementById('modal-doc').open && !document.getElementById('docPicked').hidden,
  );
  assert.equal(await page.inputValue('#doc-title'), 'beleg');
  assert.match(await page.locator('#docPicked').innerText(), /beleg\.pdf/);
  assert.deepEqual(errors, []);
});

t(
  'Wetter Start: Stundenstreifen steht auf der aktuellen Stunde, eigene Scroll-Position bleibt',
  async () => {
    const seed = FIXTURE();
    seed.tp_start = day(0);
    await open(seed, {
      beforeGoto: (p) =>
        p.route(/api\.open-meteo/, (r) => {
          const hours = Array.from(
            { length: 24 },
            (_, h) => `${day(0)}T${String(h).padStart(2, '0')}:00`,
          );
          r.fulfill({
            contentType: 'application/json',
            headers: { 'access-control-allow-origin': '*' },
            body: JSON.stringify({
              daily: {
                time: [day(0), day(1)],
                weather_code: [3, 3],
                temperature_2m_max: [9, 8],
                temperature_2m_min: [1, 2],
                precipitation_probability_max: [20, 30],
              },
              hourly: {
                time: hours,
                temperature_2m: hours.map(() => 5),
                precipitation_probability: hours.map(() => 10),
                weather_code: hours.map(() => 3),
              },
            }),
          });
        }),
    });
    await page.waitForFunction(() => document.querySelector('#homeWeather .wx-h.is-now'));
    const nowVisible = () =>
      page.evaluate(() => {
        const s = document.querySelector('#homeWeather .wx-strip');
        const n = s.querySelector('.is-now').getBoundingClientRect(),
          b = s.getBoundingClientRect();
        return n.left >= b.left - 1 && n.right <= b.right + 1;
      });
    await page.waitForTimeout(200);
    assert.equal(await nowVisible(), true);
    // Neu zeichnen (Aktualisieren, Sprachwechsel) springt nicht auf 0 Uhr zurück
    await page.evaluate(() => window.weatherFeature.renderHome());
    await page.waitForTimeout(200);
    assert.equal(await nowVisible(), true);
    // Vom Nutzer gescrollte Position bleibt beim Neuzeichnen
    await page.evaluate(() => {
      const s = document.querySelector('#homeWeather .wx-strip');
      s.dispatchEvent(new Event('pointerdown'));
      s.scrollLeft = s.scrollWidth;
      s.dispatchEvent(new Event('scroll'));
    });
    const left = await page.evaluate(
      () => document.querySelector('#homeWeather .wx-strip').scrollLeft,
    );
    await page.evaluate(() => window.weatherFeature.renderHome());
    await page.waitForTimeout(200);
    assert.equal(
      await page.evaluate(() => document.querySelector('#homeWeather .wx-strip').scrollLeft),
      left,
    );
    assert.deepEqual(errors, []);
  },
);

t('Englisch: Beschreibung wird übersetzt angezeigt, Speicherung bleibt deutsch', async () => {
  const seed = FIXTURE();
  seed.tp_lang = 'en';
  const acts = JSON.parse(seed.tp_acts);
  acts[0].desc =
    'Der älteste Tempel der Stadt. Er wurde im Jahr 645 gegründet und ist sehr beliebt.';
  seed.tp_acts = JSON.stringify(acts);
  let asked = 0;
  await open(seed, {
    beforeGoto: (p) =>
      p.route(/translate\.googleapis\.com/, (r) => {
        asked++;
        r.fulfill({
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          // eine Zeile je angefragtem Text, wie das Original
          body: JSON.stringify([
            new URL(r.request().url()).searchParams
              .get('q')
              .split('\n')
              .map((q) => [
                (/lteste/.test(q) ? 'The oldest temple in the city. Founded in 645.' : 'Other') +
                  '\n',
                q,
              ]),
          ]),
        });
      }),
  });
  await page.evaluate(() => switchView('view-activities', ''));
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.act-desc')].some((e) => /oldest temple/.test(e.textContent)),
  );
  assert.ok(asked >= 1);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('tp_acts'))[0].desc);
  assert.match(stored, /älteste Tempel/);
  assert.deepEqual(errors, []);
});

t(
  'Englisch: vorhandene englische Wikipedia-Fassung (descEn) wird ohne Übersetzung angezeigt',
  async () => {
    const seed = FIXTURE();
    seed.tp_lang = 'en';
    const acts = JSON.parse(seed.tp_acts);
    acts[0].desc = 'Der älteste Tempel der Stadt.';
    acts[0].descEn = 'The oldest temple in the city, founded in 645.';
    seed.tp_acts = JSON.stringify(acts);
    let asked = 0;
    await open(seed, {
      beforeGoto: (p) =>
        p.route(/translate\.googleapis\.com/, (r) => {
          if (/lteste/.test(decodeURIComponent(r.request().url()))) asked++;
          r.abort();
        }),
    });
    await page.evaluate(() => switchView('view-activities', ''));
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.act-desc')].some((e) => /founded in 645/.test(e.textContent)),
    );
    assert.equal(asked, 0);
    assert.deepEqual(errors, []);
  },
);

t(
  'Mietwagen über mehrere Etappen: dieselbe Buchung ist bei beiden Etappen sichtbar und bearbeitbar',
  async () => {
    const seed = FIXTURE();
    const places = JSON.parse(seed.tp_places);
    places.push({
      id: 4,
      name: 'Nara',
      nights: 1,
      lat: 34.6851,
      lng: 135.8048,
      hotel: 'Nara Hotel',
      transport: 'Mietwagen',
    });
    places[2].transit = {
      train: 'Note e-POWER',
      seat: 'Nr. 26122002852',
      note: 'Rückgabe: Flughafen',
    };
    seed.tp_places = JSON.stringify(places);
    await open(seed);
    await page.evaluate(() => switchView('view-places', ''));
    const legs = page.locator('#placesList .transit-leg:not(.transit-leg--end)');
    const osaka = legs.nth(1),
      nara = legs.nth(2);
    await nara.locator('> summary').click();
    const body = nara.locator('.transit-body');
    assert.match(await body.innerText(), /Note e-POWER/);
    assert.match(await body.innerText(), /Same booking|Gleiche Buchung/);
    assert.match(await nara.locator('> summary').innerText(), /Note e-POWER/);
    // Der Knopf öffnet die Buchung der Etappe, zu der sie gehört
    await nara.locator('.transit-shared .transit-edit').click();
    await page.waitForFunction(() => document.getElementById('modal-transit')?.open);
    assert.equal(await page.inputValue('#transit-train'), 'Note e-POWER');
    await page.evaluate(() => document.getElementById('modal-transit').close());
    // Eigene Buchung der Etappe: kein Mitzeigen mehr; Zug-Etappe zeigt nichts fremdes
    assert.doesNotMatch(await legs.nth(0).innerText(), /Note e-POWER/);
    assert.match(await osaka.innerText(), /Note e-POWER/);
    assert.deepEqual(errors, []);
  },
);

t(
  'Mietwagen über mehrere Etappen: Anhang der einen Etappe erscheint auch bei der anderen mit eigenen Buchungsdaten',
  async () => {
    const seed = FIXTURE();
    const places = JSON.parse(seed.tp_places);
    places[2].transit = { train: 'Note e-POWER', seat: 'Nr. 1' }; // Osaka
    places.push({
      id: 4,
      name: 'Nara',
      nights: 1,
      lat: 34.6851,
      lng: 135.8048,
      hotel: 'Nara Hotel',
      transport: 'Mietwagen',
      transit: { train: 'Note e-POWER', seat: 'Nr. 1' },
    });
    seed.tp_places = JSON.stringify(places);
    await open(seed);
    await page.evaluate(() =>
      documentsFeature.sync.put({
        id: 'dleg',
        title: 'Mietwagen Beleg',
        cat: 'other',
        kind: 'image',
        ref: 'leg:3',
        created: 1,
        blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
      }),
    );
    await page.evaluate(async () => {
      await documentsFeature.load?.();
      renderPlaces();
      switchView('view-places', '');
    });
    const nara = page.locator('#placesList .transit-leg:not(.transit-leg--end)').nth(2);
    await nara.locator('> summary').click();
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('#placesList .transit-leg')].some((l) =>
          /Mietwagen Beleg/.test(l.innerText),
        ),
      null,
      { timeout: 5000 },
    );
    assert.match(await nara.innerText(), /Mietwagen Beleg/);
    assert.deepEqual(errors, []);
  },
);

t(
  'Neue Station: nur Ort suchen genügt (kein Namensfeld), Transport wird an der Etappe gewählt',
  async () => {
    await open();
    await page.route(/nominatim\.openstreetmap\.org\/search/, (r) =>
      r.fulfill({
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify([
          {
            name: 'Nara',
            display_name: 'Nara, Japan',
            lat: '34.6851',
            lon: '135.8048',
            type: 'city',
          },
        ]),
      }),
    );
    await page.evaluate(() => switchView('view-places', ''));
    await page.evaluate(() => showDialog('modal-place'));
    assert.equal(await page.locator('#modal-place #p-name:visible').count(), 0);
    await page.fill('#p-search', 'Nara');
    await page.click('#modal-place [data-click="savePlace()"]');
    await page.waitForFunction(() => places.some((p) => p.name === 'Nara'));
    assert.equal(await page.evaluate(() => places.at(-1).transport), 'Ausstehend');
    // Verkehrsmittel direkt an der Etappe wählen
    const leg = page.locator('#placesList .transit-leg:not(.transit-leg--end)').last();
    await leg.locator('> summary').click();
    await leg.locator('.transit-quick [data-mode="Flug"]').click();
    assert.equal(await page.evaluate(() => places.at(-1).transport), 'Flug');
    assert.deepEqual(errors, []);
  },
);

t(
  'Dokumente: eine Kategorie Transport, alte Kategorien ticket/jrpass erscheinen darunter',
  async () => {
    await open();
    await page.evaluate(async () => {
      const mk = (id, cat) => ({
        id,
        title: 'Beleg ' + id,
        cat,
        kind: 'image',
        created: 1,
        blob: new Blob([new Uint8Array([1])], { type: 'image/png' }),
      });
      await documentsFeature.sync.put(mk('a1', 'ticket'));
      await documentsFeature.sync.put(mk('a2', 'jrpass'));
    });
    const opts = await page.evaluate(() => {
      documentsFeature.openAdd?.();
      return [...document.querySelectorAll('#doc-cat option')].map((o) => o.value);
    });
    assert.deepEqual(opts, ['passport', 'transport', 'hotel', 'insurance', 'other']);
    assert.deepEqual(errors, []);
  },
);

t(
  'Beleg gelesen: erkanntes Verkehrsmittel ersetzt die bisherige Wahl; Auswahl auch bei Anreise und Rückreise',
  async () => {
    await open();
    await go('view-places', 'Stationen');
    const id = await page.evaluate(() => {
      places[2].transit = null;
      places[2].transport = 'Zug'; // vom Nutzer gewählt – der gelesene Mietwagen-Beleg ersetzt es
      saveData();
      return places[2].id;
    });
    const mail =
      'Reservierungsnummer: W8350993\nAbholort: Mietstandort Hakata Eki Chikushi-guchi\nRückgabeort: Miyazaki Tachibana-dori\nFahrzeugklasse: EA CLASS Ökoauto\nAbholdatum: 20.12.2026 09:30\nMietzeitraum: 20.12.2026 - 25.12.2026';
    const run = page.evaluate(
      ([id, mail]) => window.bookingRead.applyTransit('leg:' + id, mail, null, false),
      [id, mail],
    );
    const review = page.locator('#modal-booking-review');
    await review.locator('[data-br="ok"]').waitFor({ timeout: 10000 });
    await review.locator('[data-br="ok"]').click();
    await run;
    assert.equal(
      await page.evaluate((i) => places.find((x) => x.id === i).transport, id),
      'Mietwagen',
    );
    // Anreise und Rückreise: Auswahl wie bei den Etappen
    const arrival = page.locator('#placesList .transit-leg--end').first();
    await arrival.locator('> summary').click();
    await arrival.locator('.transit-quick [data-mode="Zug"]').click();
    assert.equal(await page.evaluate(() => arrivalTransport), 'Zug');
    const ret = page.locator('#placesList .transit-leg--end').last();
    await ret.locator('> summary').click();
    await ret.locator('.transit-quick [data-mode="Bus"]').click();
    assert.equal(await page.evaluate(() => returnTransport), 'Bus');
    assert.deepEqual(errors, []);
  },
);

test('Sehenswürdigkeiten: Geschäfte (Fahrradladen, Verleih) werden nicht vorgeschlagen', async () => {
  await open(FIXTURE());
  const r = await page.evaluate(() => ({
    title: ['North Bicycle', 'Rent-a-car Sapporo', 'Hokkaido Shrine', 'Odori Park'].map((t) =>
      nonSightByName({ type: '🏯 Sehenswürdigkeit', title: t }),
    ),
    desc: [
      'North Bicycle ist ein Fahrradladen oder -verleih in Sapporo.',
      'Der Hokkaidō-Schrein ist ein Shintō-Schrein in Sapporo.',
      'Asahi No.1 Dam ist ein Gravitationsdamm in der Präfektur Hokkaido in Japan, der für die Wasserversorgung verwendet wird.',
      'Asahi No.1 Dam is a gravity dam in Hokkaido Prefecture, Japan.',
    ].map((d) => notASight(d, { t: '🏯 Sehenswürdigkeit' })),
  }));
  assert.deepEqual(r.title, [true, true, false, false]);
  assert.deepEqual(r.desc, [true, false, true, true]);
});

t(
  'Airbnb-Screenshot ohne Hotelnamen: Adresse wird gelesen, verortet, angezeigt und für die Route genutzt',
  async () => {
    await open();
    await page.route(/photon\.komoot\.io/, (r) =>
      r.fulfill({
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({
          features: [{ properties: { name: 'x' }, geometry: { coordinates: [139.71, 35.69] } }],
        }),
      }),
    );
    const res = page.evaluate(async () => {
      places[0].hotel = '';
      places[0].hotelLat = places[0].hotelLng = null;
      window.Tesseract = {
        recognize: async () => ({
          data: {
            text: 'Unterkunft in Asahikawa\nGastgeber:in ist BreakOut\nCheck-in Check-out\n15:00 10:00\n© Anreise\n4-chome-1-18 Nagayama 4 Jo\nHausregeln',
          },
        }),
      };
    });
    await res;
    await go('view-places', 'Stationen');
    const card = page.locator('#placesList .place-card.station >> nth=0');
    await card.locator('.station-head').click();
    await card.locator('.att-add').click();
    await page.waitForFunction(() => document.getElementById('modal-doc').open);
    await page.setInputFiles('#docFileInput', {
      name: 'airbnb.png',
      mimeType: 'image/png',
      buffer: PNG,
    });
    await page.fill('#doc-title', 'Airbnb');
    await page.click('#docSaveBtn');
    const review = page.locator('#modal-booking-review');
    await review.locator('[data-br="ok"]').waitFor({ timeout: 20000 });
    assert.equal(await review.locator('#br-hotel').inputValue(), 'Unterkunft in Asahikawa');
    assert.equal(await review.locator('#br-address').inputValue(), '4-chome-1-18 Nagayama 4 Jo');
    await review.locator('[data-br="ok"]').click();
    await page.waitForFunction(() => places[0].hotelLat === 35.69, null, { timeout: 15000 });
    assert.equal(
      await page.locator('#placesList .hotel-addr').first().innerText(),
      '4-chome-1-18 Nagayama 4 Jo',
    );
    assert.match(
      decodeURIComponent(await page.evaluate(() => hotelNavUrl(places[0]))),
      /destination=4-chome-1-18 Nagayama 4 Jo, /,
    );
    // Gleichen Namen bestätigen behält die Adresse, ein neuer Name verwirft sie
    const keep = await page.evaluate(async () => {
      const id = places[0].id;
      document.getElementById(`hi-${id}`).value = places[0].hotel;
      await saveHotelFromInput(id);
      const a = places[0].hotelAddress;
      await saveHotel(id, 'Anderes Hotel');
      return [a, places[0].hotelAddress];
    });
    assert.deepEqual(keep, ['4-chome-1-18 Nagayama 4 Jo', '']);
    assert.deepEqual(errors, []);
  },
);

t(
  'Mein Standort abseits der Stationen (Otaru bei Sapporo): sucht rund um den Standort',
  async () => {
    await open();
    await go('view-activities', 'Aktivitäten');
    const r = await page.evaluate(async () => {
      places[0].name = 'Sapporo';
      places[0].lat = 43.0618;
      places[0].lng = 141.3545;
      places[0].hotelLat = places[0].hotelLng = null;
      acts = [
        normAct(
          {
            id: 1,
            topPlace: 'Sapporo',
            type: '🏯 Sehenswürdigkeit',
            title: 'Sapporo Clock Tower',
            lat: 43.0626,
            lng: 141.3536,
            desc: 'x',
          },
          0,
        ),
      ];
      cityBooted.Sapporo = true;
      window.__q = [];
      nominatimFetch = async () => ({ json: async () => ({ address: { city: 'Otaru' } }) });
      wikiCatQuery = async (l, lat, lng, cat) => {
        window.__q.push([+lat.toFixed(2), +lng.toFixed(2)]);
        return l === 'en' && cat.t === '🏯 Sehenswürdigkeit'
          ? [
              { title: 'Otaru Canal', lat: 43.1987, lng: 141.0029 },
              { title: 'Odori Park', lat: 43.0605, lng: 141.3469 },
            ]
          : [];
      };
      fetchPOIDetails = async (p, city) => ({ desc: `${p.title} in ${city}`, imgUrl: null });
      userLocation = { lat: 43.1907, lng: 140.9947 };
      useType('🏯 Sehenswürdigkeit');
      setFilter('__here__');
      return document.getElementById('activitiesList').innerText;
    });
    assert.doesNotMatch(r, /Keine Aktivitäten/); // während der Suche: „wird geladen“
    await page.waitForFunction(
      () => /Otaru Canal|Otaru-Kanal/.test(document.getElementById('activitiesList').innerText),
      null,
      { timeout: 15000 },
    );
    const s = await page.evaluate(() => ({
      q: window.__q,
      canal: acts.find((a) => a.title === 'Otaru Canal'),
      odori: acts.some((a) => a.title === 'Odori Park'),
      far: actTooFar(acts.find((a) => a.title === 'Otaru Canal')),
    }));
    assert.ok(
      s.q.some(([a, b]) => a === 43.19 && b === 140.99),
      JSON.stringify(s.q),
    );
    assert.equal(s.canal.topPlace, 'Sapporo');
    assert.equal(s.canal.desc, 'Otaru Canal in Otaru');
    assert.equal(s.far, false); // bleibt beim nächsten Start erhalten
    assert.equal(s.odori, false); // liegt in Sapporo, nicht im Umkreis
    // Aktualisieren unterwegs lässt die Liste der Station in Ruhe
    await page.evaluate(() => refreshActivities());
    assert.ok(await page.evaluate(() => acts.some((a) => a.title === 'Sapporo Clock Tower')));
    assert.ok(await page.evaluate(() => acts.some((a) => a.title === 'Otaru Canal')));
    assert.deepEqual(errors, []);
  },
);

// ── Erdbeben & Tsunami, Steuererstattung, geteilte Dateien ──
const jst = (ms) => new Date(ms + 9 * 36e5).toISOString().slice(0, 19) + '+09:00';
const jma = (p, { tsunami = [], fail = () => false } = {}) =>
  p.route(/www\.jma\.go\.jp\/bosai/, (r) => {
    if (fail()) return r.abort();
    const at = jst(Date.now() - 20 * 60000);
    const quakes = [
      {
        ctt: '2',
        eid: 'e1',
        at,
        ift: '発表',
        cod: '+35.8+140.1-50000/',
        mag: '5.6',
        maxi: '4',
        en_anm: 'Chiba Prefecture <b>',
      },
      {
        ctt: '1',
        eid: 'e2',
        at,
        ift: '発表',
        cod: '+32.5+130.6-10000/',
        mag: '3.2',
        maxi: '2',
        en_anm: 'Kumamoto',
      },
    ];
    r.fulfill({
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify(/tsunami/.test(r.request().url()) ? tsunami : quakes),
    });
  });
const TSUNAMI = () => [
  {
    ctt: '1',
    eid: '20261222200000',
    rdt: jst(Date.now() - 10 * 60000),
    ift: '発表',
    kind: [{ code: '100', kind: '津波警報' }],
  },
];

t(
  'Erdbeben: Hinweis auf Start und in den Notfall-Infos, ausblendbar, Warnung mit Verhalten',
  async () => {
    const seed = FIXTURE();
    seed.tp_start = day(-1);
    await open(seed, { beforeGoto: (p) => jma(p, { tsunami: TSUNAMI() }) });
    await page.waitForSelector('#homeQuake .qk-banner');
    const txt = await page.locator('#homeQuake').innerText();
    assert.match(txt, /Tsunami-Warnung/);
    assert.match(txt, /höher gelegenes Gelände/);
    assert.match(txt, /Erdbeben der Stärke 5,6, vor 20 Min\./);
    assert.match(txt, /km von Tokio, stärkste Intensität 4/);
    await page.locator('[data-qk-hide^="q"]').click();
    assert.equal(await page.locator('#homeQuake .qk-banner').count(), 1);
    await page.locator('#homeQuake [data-qk-open]').click();
    const card = page.locator('#emQuake');
    await card.waitFor();
    assert.match(await card.innerText(), /Chiba Prefecture <b>/);
    assert.doesNotMatch(await card.innerText(), /Kumamoto/);
    assert.match(await card.innerText(), /kein Ersatz für eine Warn-App/);
    assert.match(await card.innerText(), /anderen Gefahren sind gerade nicht abrufbar/);
    assert.deepEqual(errors, []);
  },
);

t(
  'Erdbeben: ohne Verbindung steht nie „keine Warnung“; vor der Reise wird nichts geladen',
  async () => {
    let asked = 0,
      down = true;
    await open(FIXTURE(), {
      beforeGoto: (p) =>
        jma(p, {
          fail: () => {
            asked++;
            return down;
          },
        }),
    });
    await page.waitForTimeout(2000);
    assert.equal(asked, 0);
    await go('view-emergency', 'Notfall');
    await page.waitForFunction(() =>
      /Aktuelle Meldungen sind gerade nicht abrufbar/.test(
        document.getElementById('emQuake')?.innerText,
      ),
    );
    assert.doesNotMatch(await page.locator('#emQuake').innerText(), /Keine Tsunami-Warnung/);
    down = false;
    await page.locator('[data-qk-reload]').click();
    await page.waitForFunction(() =>
      /Keine Tsunami-Warnung/.test(document.getElementById('emQuake')?.innerText),
    );
    down = true;
    await page.locator('[data-qk-reload]').click();
    await page.waitForFunction(() =>
      /Aktuelle Meldungen sind gerade nicht abrufbar/.test(
        document.getElementById('emQuake')?.innerText,
      ),
    );
    assert.doesNotMatch(await page.locator('#emQuake').innerText(), /Keine Tsunami-Warnung/);
    assert.deepEqual(errors, []);
  },
);

t(
  'Steuererstattung: beim Erfassen ankreuzen, Summe sehen, umschalten, Erinnerung vor der Ausreise',
  async () => {
    const seed = FIXTURE();
    seed.tp_start = day(-8); // letzte Nacht: morgen Ausreise
    await open(seed);
    await go('view-budget', 'Reisekosten');
    await page.evaluate(() => openBudgetModal());
    assert.equal(await page.locator('#b-taxfree-row').isVisible(), false);
    await page.locator('#b-cat-chips [data-cat="Shopping"]').click();
    await page.locator('#b-taxfree-row').click();
    assert.equal(await page.locator('#b-taxfree').isChecked(), true);
    await page.fill('#b-amount', '17600');
    await page.locator('#modal-budget .btn', { hasText: 'Speichern' }).click();
    const card = page.locator('#taxfreeCard');
    await card.waitFor();
    assert.match(await card.innerText(), /Bis zu 10,00\s*€ zurück/);
    const stored = () =>
      page.evaluate(() => JSON.parse(localStorage.getItem('tp_budget')).entries.at(-1).taxFree);
    assert.equal(await stored(), true);
    await go('view-home', 'Start');
    await page.waitForFunction(() =>
      /Morgen Ausreise/.test(document.getElementById('homeReminder')?.innerText),
    );
    await go('view-budget', 'Reisekosten');
    await page.locator('[data-taxfree]').click();
    assert.equal(await card.count(), 0);
    assert.equal(await stored(), undefined);
    assert.deepEqual(errors, []);
  },
);

t(
  'Web Share Target: geteiltes Bild kommt über den Service Worker im Dokument-Dialog an',
  async () => {
    await open();
    const seeded = await page.evaluate(() => JSON.stringify(localStorage));
    await ctx.close();
    ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE' });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    page = await ctx.newPage();
    errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + 'impressum.html');
    await page.evaluate((s) => {
      Object.entries(JSON.parse(s)).forEach(([k, v]) => localStorage.setItem(k, v));
      sessionStorage.setItem('tp_crawled_session', '1');
    }, seeded);
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('./sw.js');
      const reg = await navigator.serviceWorker.ready;
      if (reg.active.state !== 'activated')
        await new Promise((r) =>
          reg.active.addEventListener('statechange', (e) => e.target.state === 'activated' && r()),
        );
    });
    await page.goto(base + 'impressum.html');
    const share = (names) =>
      page.evaluate((list) => {
        const f = document.createElement('form');
        f.method = 'POST';
        f.enctype = 'multipart/form-data';
        f.action = './?share-target';
        const i = document.createElement('input');
        i.type = 'file';
        i.name = 'files';
        i.multiple = true;
        const dt = new DataTransfer();
        list.forEach((n) =>
          dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], n, { type: 'image/png' })),
        );
        i.files = dt.files;
        f.append(i);
        document.body.append(f);
        f.submit();
      }, names);
    await share(['airbnb.png']);
    await page.waitForFunction(
      () =>
        document.getElementById('modal-doc')?.open && !document.getElementById('docPicked').hidden,
      null,
      { timeout: 20000 },
    );
    assert.match(await page.locator('#docPicked').innerText(), /airbnb\.png/);
    assert.doesNotMatch(page.url(), /share-target/);
    // Nichts davon liegt unverschlüsselt im Cache, und ein zweites Abholen liefert nichts mehr
    const left = await page.evaluate(async () => {
      const urls = [];
      for (const n of await caches.keys())
        for (const r of await (await caches.open(n)).keys()) urls.push(r.url);
      const again = await new Promise((res) => {
        const ch = new MessageChannel();
        ch.port1.onmessage = (e) => res(e.data);
        navigator.serviceWorker.controller.postMessage({ type: 'share-take' }, [ch.port2]);
      });
      return {
        shared: urls.filter((u) => /share|airbnb/.test(u) && !/features\/share/.test(u)),
        again,
      };
    });
    assert.deepEqual(left, { shared: [], again: null });
    assert.deepEqual(errors, []);
  },
);

// ── Weltweit: Länder ohne eigenen Eintrag im App-Code ──
const TRIP = (country, name, lat, lng, start) => {
  const seed = FIXTURE();
  Object.assign(seed, {
    tp_start: start,
    tp_tripcountry: country,
    tp_tripcountry_manual: '1',
    tp_places: JSON.stringify([{ id: 1, name, lat, lng, nights: 4, hotel: 'Hotel' }]),
    tp_acts: '[]',
    tp_budget: JSON.stringify({ budget: {}, entries: [] }),
  });
  return seed;
};
const world = (p, { hazardsDown = false } = {}) =>
  p.route(/earthquake\.usgs\.gov|www\.gdacs\.org/, (r) => {
    const quakes = [
      ['a', 6.8, 121.5, 14.2, '30 km S of Manila, Philippines', 40],
      ['b', 7.5, -70, -30, 'Chile', 60],
    ].map(([id, mag, lng, lat, place, min]) => ({
      id,
      properties: { mag, place, time: Date.now() - min * 60000, type: 'earthquake' },
      geometry: { coordinates: [lng, lat, 10] },
    }));
    const haz = [
      ['TC', 'Orange', 'NOKO-26', 124, 13, 'PH'],
      ['FL', 'Green', '', 121, 14.5, 'PH'],
      ['WF', 'Red', '', 133, -25, 'AU'],
    ].map(([eventtype, alertlevel, eventname, lng, lat, iso2], i) => ({
      geometry: { coordinates: [lng, lat] },
      properties: {
        eventtype,
        alertlevel,
        eventname,
        eventid: i,
        iscurrent: 'true',
        country: iso2,
        datemodified: new Date(Date.now() - 36e5).toISOString().slice(0, 19),
        affectedcountries: [{ iso2 }],
        url: { report: i ? 'javascript:alert(1)' : 'https://www.gdacs.org/report.aspx?eventid=1' },
      },
    }));
    const gdacs = /gdacs/.test(r.request().url());
    if (gdacs && hazardsDown) return r.abort();
    r.fulfill({
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ features: gdacs ? haz : quakes }),
    });
  });

t('Weltweit: Philippinen – Beben und Wirbelsturm auf Start und in den Notfall-Infos', async () => {
  await open(TRIP('Philippinen', 'Manila', 14.6, 120.98, day(-1)), { beforeGoto: (p) => world(p) });
  await page.waitForFunction(() => document.querySelectorAll('#homeQuake .qk-banner').length === 2);
  const txt = await page.locator('#homeQuake').innerText();
  assert.match(
    txt,
    /Erdbeben der Stärke 6,8, vor 40 Min\.[\s\S]*km von Manila\.[\s\S]*Tsunami ist möglich/,
  );
  assert.match(txt, /Wirbelsturm NOKO-26[\s\S]*Stufe Orange/);
  await page.locator('#homeQuake [data-qk-open]').first().click();
  const card = page.locator('#emQuake');
  await card.waitFor();
  const c = await card.innerText();
  assert.match(c, /Manila, Philippines/);
  assert.doesNotMatch(c, /Chile|Waldbrand AU|Keine Tsunami-Warnung/);
  assert.match(c, /Tsunami-Warnungen zeigt die App nur für Japan/);
  assert.equal(await card.locator('a[href^="javascript"]').count(), 0);
  assert.deepEqual(errors, []);
});

t(
  'Weltweit: Kenia – Notruf, Währung und Sprache; Ausfall von GDACS ist kein „keine Meldungen“',
  async () => {
    await open(TRIP('Kenia', 'Nairobi', -1.29, 36.82, day(-1)), {
      beforeGoto: (p) => world(p, { hazardsDown: true }),
    });
    await go('view-emergency', 'Notfall');
    await page.waitForFunction(() =>
      /Keine Beben ab Stärke 4,5/.test(document.getElementById('emQuake')?.innerText),
    );
    const c = await page.locator('#emQuake').innerText();
    assert.match(c, /gerade nicht abrufbar/);
    assert.doesNotMatch(c, /Keine laufenden Meldungen/);
    assert.match(await page.locator('.em-intro').innerText(), /Kenia/);
    assert.equal(await page.locator('a.em-call[href="tel:112"]').count(), 1);
    const st = await page.evaluate(async () => {
      openBudgetModal();
      const cur = document.getElementById('b-cur').value;
      document.getElementById('modal-budget').close();
      return {
        cur,
        lang: tripLangCode,
        countries: Object.keys(COUNTRY_LANG).length,
        kes: !!document.querySelector('#fxFromCcy option[value="KES"]'),
        btc: 'BTC' in fxRates,
        rate: fxRates.KES,
      };
    });
    assert.ok(st.countries > 230, String(st.countries));
    assert.deepEqual(st, { cur: 'KES', lang: 'sw', countries: st.countries, kes: true, btc: false, rate: 150 }); // prettier-ignore
    assert.deepEqual(errors, []);
  },
);

t('Weltweit: Italien – Steuererstattung nur bei Wohnsitz außerhalb der EU', async () => {
  await open(TRIP('Italien', 'Rom', 41.9, 12.5, day(-1)), { beforeGoto: (p) => world(p) });
  await go('view-budget', 'Reisekosten');
  const shopping = async () => {
    await page.evaluate(() => openBudgetModal());
    await page.locator('#b-cat-chips [data-cat="Shopping"]').click();
    const row = page.locator('#b-taxfree-row');
    const out = (await row.isVisible()) ? await row.innerText() : null;
    await page.evaluate(() => document.getElementById('modal-budget').close());
    return out;
  };
  assert.equal(await shopping(), null);
  await page.evaluate(() => document.getElementById('home-noneu').click());
  assert.match(await shopping(), /Ab 70,01\s*€ je Beleg/);
  await page.reload();
  await page.waitForFunction(() => document.getElementById('home-noneu')?.checked);
  assert.deepEqual(errors, []);
});

t('Verbindungen: nur auf Tippen, Ortszeit, Später blättert, Ausfall mit Hinweis', async () => {
  const asked = [];
  let down = false;
  await open(FIXTURE(), {
    beforeGoto: (p) =>
      p.route(/api\.transitous\.org/, (r) => {
        const u = new URL(r.request().url());
        asked.push(u);
        if (down) return r.abort();
        const later = u.searchParams.get('pageCursor') === 'N';
        const d = u.searchParams.get('time').slice(0, 10);
        const at = (h) => new Date(Date.parse(`${d}T23:00:00Z`) + (h + (later ? 5 : 0)) * 36e5);
        const stop = (name) => ({ name, tz: 'Asia/Tokyo' });
        r.fulfill({
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          body: JSON.stringify({
            previousPageCursor: 'P',
            nextPageCursor: 'N',
            itineraries: [
              {
                legs: [
                  {
                    mode: 'HIGHSPEED_RAIL',
                    displayName: '<b>Nozomi 7',
                    from: stop('Tokyo'),
                    to: stop('Kyoto'),
                    startTime: at(1),
                    endTime: at(3.25),
                  },
                ],
              },
            ],
          }),
        });
      }),
  });
  await go('view-places', 'Stationen');
  await page
    .locator('.transit-leg', { has: page.locator('.tc') })
    .first()
    .locator('summary')
    .first()
    .click();
  const box = page.locator('.tc').first();
  await box.waitFor();
  assert.equal(asked.length, 0);
  await box.locator('[data-tc-act="go"]').click();
  await box.locator('.tc-row').waitFor();
  const txt = await box.innerText();
  assert.match(
    txt,
    /09:00 – 11:15[\s\S]*2 Std\. 15 Min\. · direkt[\s\S]*<b>Nozomi 7[\s\S]*Tokyo → Kyoto/,
  );
  assert.equal(await box.locator('a[href="https://transitous.org/sources/"]').count(), 1);
  assert.match(asked[0].searchParams.get('fromPlace'), /^-?\d+\.\d{3},-?\d+\.\d{3}$/);
  await box.locator('[data-tc-act="next"]').click();
  await page.waitForFunction(() => /14:00 – 16:15/.test(document.querySelector('.tc').innerText));
  down = true;
  await box.locator('[data-tc-act="next"]').click();
  await page.waitForFunction(() =>
    /nicht erreichbar/.test(document.querySelector('.tc').innerText),
  );
  assert.equal(asked.length, 3);
  assert.deepEqual(errors, []);
});

t('Weg im Tagesplan: Schätzung ohne Uhrzeit, Verbindung wählen, Erinnerung folgt', async () => {
  const seed = FIXTURE();
  seed.tp_start = day(-1);
  const act = (id, title, time, lat, lng) => ({ id, topPlace: 'Tokio', type: '🏯 Sehenswürdigkeit', title, desc: '', lat, lng, favorite: true, day: day(1), dayOrder: id, time }); // prettier-ignore
  seed.tp_acts = JSON.stringify([
    act(1, 'Senso-ji', '10:00', 35.7148, 139.7967),
    act(2, 'Shibuya Sky', '14:00', 35.6585, 139.7022),
  ]);
  const asked = [];
  await open(seed, {
    beforeGoto: (p) =>
      p.route(/api\.transitous\.org/, (r) => {
        const q = new URL(r.request().url()).searchParams;
        asked.push(q);
        const end = Date.parse(q.get('time'));
        const it = (before) => ({
          startTime: new Date(end - before * 6e4),
          endTime: new Date(end - (before - 40) * 6e4),
          legs: [
            {
              mode: 'SUBWAY',
              displayName: 'Ginza',
              from: { name: 'Asakusa', tz: 'Asia/Tokyo' },
              to: { name: 'Shibuya', tz: 'Asia/Tokyo' },
              startTime: new Date(end - (before - 5) * 6e4),
              endTime: new Date(end - (before - 38) * 6e4),
            },
          ],
        });
        r.fulfill({
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          body: JSON.stringify({ itineraries: [it(50), it(30)] }), // die zweite käme zu spät an
        });
      }),
  });
  await go('view-dayplan', 'Tagesplan');
  await page.locator(`.dp-days [data-day="${day(1)}"]`).click();
  const row = page.locator('.lv-row[data-id="2"]');
  await row.waitFor();
  assert.match(await row.innerText(), /^\s*ca\. \d+ Min\. Weg\s*$/);
  assert.equal(asked.length, 0);
  const ev = () => page.evaluate(() => reminders.buildEvents().find((e) => /Shibuya/.test(e.text)));
  assert.equal(await ev(), undefined); // ohne gewählte Verbindung keine Erinnerung
  await row.click();
  const dlg = page.locator('#modal-leave');
  await dlg.locator('.tc-row').first().waitFor();
  assert.match(await dlg.innerText(), /ab Unterkunft[\s\S]*Ginza/);
  assert.notEqual(asked[0].get('arriveBy'), 'true');
  await dlg.locator('.lv-pick').first().click();
  assert.match(await dlg.locator('.lv-pick').first().innerText(), /Gewählt: um \d\d:\d\d losgehen/);
  const after = await ev();
  assert.match(after.text, /Losgehen um \d\d:\d\d: Shibuya Sky, Ginza/);
  await page.keyboard.press('Escape');
  assert.match(await row.innerText(), /^\s*Ginza\s*$/);
  assert.deepEqual(errors, []);
});

t('Losgehen: Etappe mit Mietwagen zeigt Fahrzeit über Straßen statt Bahn', async () => {
  const seed = FIXTURE();
  seed.tp_acts = JSON.stringify([
    { id: 5, topPlace: 'Osaka', type: '🏯 Sehenswürdigkeit', title: 'Burg Himeji', desc: '', lat: 34.8394, lng: 134.6939, favorite: true, day: day(10), dayOrder: 0, time: '12:00' }, // prettier-ignore
  ]);
  let transit = 0;
  await open(seed, {
    beforeGoto: async (p) => {
      await p.route(/router\.project-osrm\.org\/route/, (r) =>
        r.fulfill({
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          body: JSON.stringify({ code: 'Ok', routes: [{ distance: 95000, duration: 5100 }] }),
        }),
      );
      await p.route(/api\.transitous\.org/, (r) => (transit++, r.abort()));
    },
  });
  await go('view-dayplan', 'Tagesplan');
  await page.locator(`.dp-days [data-day="${day(10)}"]`).click();
  const row = page.locator('.lv-row[data-id="5"]');
  await page.waitForFunction(() =>
    /1 Std\. 30 Min\. mit dem Auto/.test(document.querySelector('.lv-row')?.innerText || ''),
  );
  assert.doesNotMatch(await row.innerText(), /\d\d:\d\d/);
  await row.click();
  const txt = await page.locator('#modal-leave').innerText();
  assert.match(txt, /Fahrzeit mit dem Auto/);
  assert.doesNotMatch(txt, /Bahn oder Bus|Keine Verbindung/);
  assert.equal(transit, 0);
  assert.deepEqual(errors, []);
});

t('Start und Listen: Packliste und Plus-Knopf verdecken nichts', async () => {
  const seed = FIXTURE();
  seed.tp_start = day(0);
  seed.tp_budget = JSON.stringify({
    budget: {},
    entries: Array.from({ length: 25 }, (_, i) => ({ id: i + 1, cat: 'Essen', amount: 10, desc: 'Ramen ' + i, date: day(0) })), // prettier-ignore
  });
  await open(seed);
  const box = (s) => page.locator(s).first().boundingBox();
  const [scroll, pill] = [await box('#view-home .home-scroll'), await box('#packHandle')];
  assert.ok(scroll.y + scroll.height <= pill.y, 'Startliste endet über der Pille');
  const [from, now] = [await box('#homeDaysFrom'), await box('#homeDaysNow')];
  assert.ok(from.x + from.width + 4 <= now.x, 'Startdatum und „Heute“ berühren sich nicht');
  await go('view-budget', 'Reisekosten');
  const away = () => page.locator('#view-budget').evaluate((v) => v.classList.contains('fab-away'));
  const scrollTo = (y) =>
    page
      .locator('.budget-scroll')
      .evaluate((e, y) => (e.scrollTop = y < 0 ? e.scrollHeight : y), y);
  await scrollTo(300);
  await page.waitForFunction(() => document.querySelector('#view-budget.fab-away'));
  await scrollTo(200);
  await page.waitForFunction(() => !document.querySelector('#view-budget.fab-away'));
  await scrollTo(-1);
  await page.waitForTimeout(100);
  assert.equal(await away(), false);
  const last = await page.locator('.budget-scroll').evaluate((e) => {
    const k = [...e.querySelectorAll('button')].filter((x) => x.offsetHeight).pop();
    return k.getBoundingClientRect().bottom;
  });
  assert.ok(last <= (await box('#view-budget .fab')).y + 4, 'letzter Knopf liegt über dem Plus');
  assert.deepEqual(errors, []);
});

t('Startseite: „Als Nächstes“ ist der erste Punkt aus dem Tagesplan', async () => {
  const seed = FIXTURE();
  seed.tp_start = day(-1);
  seed.tp_plan = '[]';
  const act = (id, title, lat) => ({ id, topPlace: 'Tokio', type: '🏯 Sehenswürdigkeit', title, desc: '', lat, lng: 139.7006, favorite: true, day: day(0), dayOrder: id }); // prettier-ignore
  seed.tp_acts = JSON.stringify([act(1, 'Weit weg', 35.8), act(2, 'Nebenan', 35.7)]);
  await open(seed);
  assert.equal(await page.locator('#homeToday .home-card-title').innerText(), 'Nebenan');
  assert.deepEqual(await page.locator('#homeDay .home-day-x').allInnerTexts(), [
    'Nebenan',
    'Weit weg',
  ]);
  await go('view-dayplan', 'Tagesplan');
  assert.equal(await dayCard(day(0)).locator('.dayplan-item-title').first().innerText(), 'Nebenan');
  assert.deepEqual(errors, []);
});

t(
  'Tagesplan: sucht fehlende Bilder selbst; ohne Foto steht ein beschriftetes Ersatzbild da',
  async () => {
    const seed = FIXTURE();
    const act = (id, title, type, o = {}) => ({ id, topPlace: 'Tokio', type, title, desc: 'Text.', descDe: true, lat: 35.69 + id / 1000, lng: 139.7, favorite: true, day: day(3), dayOrder: id, ...o }); // prettier-ignore
    seed.tp_plan = '[]';
    seed.tp_acts = JSON.stringify([
      act(1, 'Otokoyama Sake Brewery Museum', '🏯 Sehenswürdigkeit', { imgTried: Date.now() }), // alter Merker zählt einmal nicht
      act(2, 'Baikoken', '🍣 Restaurant', { cuisine: ['Ramen'] }),
      act(3, 'Stadtmuseum', '🏯 Sehenswürdigkeit'),
      act(4, 'Ohne Bild', '🏯 Sehenswürdigkeit', { imgPick: 'none' }),
    ]);
    delete seed.tp_imgsrc_v6;
    const cors = { 'access-control-allow-origin': '*' };
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'); // prettier-ignore
    const json = (r, body) => r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) }); // prettier-ignore
    await open(seed, {
      beforeGoto: async (p) => {
        await p.route(/wikidata\.org|wikipedia\.org|wikivoyage\.org|overpass|api\.openverse\.org/, (r) => json(r, {})); // prettier-ignore
        await p.route(/nominatim/, (r) =>
          json(r, /\/reverse/.test(r.request().url()) ? { address: { city: 'Tokyo' } } : []),
        );
        await p.route(/commons\.wikimedia\.org\/w\/api/, (r) => {
          const q = new URL(r.request().url()).searchParams;
          const hit =
            /^Otokoyama/.test(q.get('gsrsearch') || '') && /extmetadata/.test(q.get('iiprop'));
          return json(r, hit ? { query: { pages: [{ title: 'File:Otokoyama, Tokyo.jpg', index: 1, imageinfo: [{ mime: 'image/jpeg', thumburl: 'https://upload.wikimedia.org/oto.jpg', extmetadata: { Categories: { value: 'Otokoyama Sake Brewery Museum' } } }] }] } } : {}); // prettier-ignore
        });
        await p.route(/upload\.wikimedia|Special:FilePath|arcgisonline\.com.*export/, (r) => r.fulfill({ contentType: 'image/png', headers: cors, body: png })); // prettier-ignore
      },
    });
    await go('view-dayplan', 'Tagesplan');
    await pickDay(day(3));
    const src = (id) => page.locator('.dayplan-item', { has: page.locator(`[data-id="${id}"]`) }).locator('img.dayplan-thumb'); // prettier-ignore
    await page.waitForFunction(() => document.querySelectorAll('#dayPlanList .dp-day img.dayplan-thumb').length === 3); // prettier-ignore
    // Erst das Ersatzbild, dann das gefundene Foto
    await page.waitForFunction(() => /oto\.jpg/.test(document.querySelector('#dayPlanList .dayplan-item:has([data-id="1"]) img.dayplan-thumb')?.src)); // prettier-ignore
    assert.match(await src(1).getAttribute('src'), /oto\.jpg/);
    assert.equal(await src(1).getAttribute('alt'), '');
    assert.match(decodeURIComponent(await src(2).getAttribute('src')), /Shoyu_Ramen/);
    assert.equal(await src(2).getAttribute('alt'), 'Beispielbild');
    assert.match(await src(3).getAttribute('src'), /World_Imagery\/MapServer\/export/);
    assert.equal(await src(3).getAttribute('alt'), 'Luftbild');
    assert.equal(await src(4).count(), 0);
    // Ersatzbilder gelten nicht als gefundenes Foto
    assert.deepEqual(
      await page.evaluate(() => [1, 2, 3, 4].map((id) => !!acts.find((a) => a.id === id).imgUrl)),
      [true, false, false, false],
    );
    await page.evaluate(() => poiSheet.openAct(3));
    assert.match(await page.locator('#modal-poi figcaption').innerText(), /Luftbild · Esri/);
    await page.evaluate(() => document.getElementById('modal-poi').close());
    await go('view-activities', 'Aktivitäten');
    await page.evaluate(() => setFilter('Tokio'));
    const card = page.locator('.act-card[data-act-id="2"]');
    await card.locator('.act-img-note').waitFor();
    assert.equal(await card.locator('.act-img-note').innerText(), 'Beispielbild');
    assert.equal(await page.locator('.act-card[data-act-id="1"] .act-img-note').count(), 0);
    assert.deepEqual(errors, []);
  },
);

t(
  'Bild der offiziellen Website: mit Quelle beschriftet; ein Logo wird nicht genommen',
  async () => {
    const seed = FIXTURE();
    const act = (id, title) => ({ id, topPlace: 'Tokio', type: '🍣 Restaurant', title, desc: 'Text.', descDe: true, lat: 35.69 + id / 1000, lng: 139.7, favorite: true, day: day(3), dayOrder: id }); // prettier-ignore
    seed.tp_plan = '[]';
    seed.tp_acts = JSON.stringify([act(1, 'Kawabata'), act(2, 'Umemitsu')]);
    const cors = { 'access-control-allow-origin': '*' };
    const json = (r, body) => r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) }); // prettier-ignore
    const asked = [];
    await open(seed, {
      beforeGoto: async (p) => {
        await p.route(/wikidata\.org|wikipedia\.org|wikivoyage\.org|overpass|api\.openverse\.org|commons\.wikimedia\.org\/w\/api/, (r) => json(r, {})); // prettier-ignore
        await p.route(/^https:\/\/nominatim/, (r) => {
          const q = new URL(r.request().url()).searchParams.get('q');
          const n = { Kawabata: 11, Umemitsu: 12 }[q];
          return json(r, n ? [{ name: q, osm_type: 'node', osm_id: n, extratags: { website: 'https://x.jp' }, address: { city: 'Tokyo' } }] : []); // prettier-ignore
        });
        await p.route('**/api/siteimage?**', (r) => {
          const osm = new URL(r.request().url()).searchParams.get('osm');
          asked.push(osm);
          return json(r, osm === 'N11' ? { image: 'https://kawabata.jp/haus.jpg', site: 'kawabata.jp', type: 'image/jpeg', bytes: 150000 } : { image: 'https://umemitsu.jp/og.png', site: 'umemitsu.jp', type: 'image/png', bytes: 27789 }); // prettier-ignore
        });
        await p.route(/kawabata\.jp|umemitsu\.jp|Special:FilePath/, (r) => r.fulfill({ contentType: 'image/svg+xml', headers: cors, body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="teal"/></svg>' })); // prettier-ignore
      },
    });
    await go('view-dayplan', 'Tagesplan');
    await pickDay(day(3));
    await page.waitForFunction(() => /kawabata\.jp/.test(document.querySelector('#dayPlanList .dayplan-item:has([data-id="1"]) img.dayplan-thumb')?.src)); // prettier-ignore
    await page.waitForFunction(() => acts.find((a) => a.id === 2).imgTried);
    assert.deepEqual(asked.sort(), ['N11', 'N12']);
    assert.equal(await page.evaluate(() => acts.find((a) => a.id === 2).imgUrl), null);
    await page.evaluate(() => poiSheet.openAct(1));
    const link = page.locator('#modal-poi figcaption a');
    assert.equal(await link.innerText(), 'Bild: kawabata.jp');
    assert.equal(await link.getAttribute('href'), 'https://kawabata.jp/');
    await page.evaluate(() => document.getElementById('modal-poi').close());
    await go('view-activities', 'Aktivitäten');
    await page.evaluate(() => setFilter('Tokio'));
    const note = page.locator('.act-card[data-act-id="1"] .act-img-note');
    await note.waitFor();
    assert.equal(await note.innerText(), 'Bild: kawabata.jp');
    // Bleibt nach dem Neuladen; ein anderes Bild trägt die Beschriftung nicht mehr
    assert.deepEqual(await page.evaluate(() => [imgSite(normAct(JSON.parse(localStorage.tp_acts).find((a) => a.id === 1), 0)), imgSite({ imgUrl: 'https://b.jp/x.jpg', imgWeb: { url: 'https://a.jp/x.jpg', site: 'a.jp' } }), normAct({ imgWeb: { url: 'x', site: '"><b>' } }, 0).imgWeb]), ['kawabata.jp', '', undefined]); // prettier-ignore
    assert.deepEqual(errors, []);
  },
);

t('Aktivitäten: Wikidata läuft mit, Overture erst auf „Weitere Aktivitäten laden“', async () => {
  const seed = FIXTURE();
  seed.tp_acts = '[]';
  const cors = { 'access-control-allow-origin': '*' };
  const json = (r, body) => r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) }); // prettier-ignore
  const N = 2 ** 14;
  let archive = null,
    asked = 0;
  await open(seed, {
    beforeGoto: async (p) => {
      await p.route(/wikipedia\.org|wikivoyage\.org|overpass|nominatim|commons\.wikimedia\.org\/w\/api|pollinations/, (r) => json(r, {})); // prettier-ignore
      await p.route(/Special:FilePath/, (r) => r.fulfill({ contentType: 'image/svg+xml', headers: cors, body: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>' })); // prettier-ignore
      await p.route(/^https:\/\/www\.wikidata\.org/, (r) => {
        const q = new URL(r.request().url()).searchParams;
        if (!/^nearcoord/.test(q.get('gsrsearch') || '') || !/Q33506/.test(q.get('gsrsearch'))) return json(r, {}); // prettier-ignore
        const [, la, lo] = q
          .get('gsrsearch')
          .match(/km,([\d.-]+),([\d.-]+)/)
          .map(Number);
        return json(r, { query: { pages: [{ title: 'Q77', coordinates: [{ lat: la + 0.01, lon: lo }], pageprops: { 'wb-sitelinks': '2', page_image_free: 'Garten.jpg' }, entityterms: { label: ['Hinode Garden'] } }] } }); // prettier-ignore
      });
      await p.route(/overturemaps-extras/, (r) => {
        asked++;
        if (r.request().url().includes('list-type')) return r.fulfill({ headers: cors, body: '<Key>tiles/2026-12-16.0/places.pmtiles</Key>' }); // prettier-ignore
        const [, a, b] = r
          .request()
          .headers()
          .range.match(/(\d+)-(\d+)/)
          .map(Number);
        return r.fulfill({ status: 206, headers: cors, body: archive.subarray(a, b + 1) });
      });
    },
  });
  await page.waitForFunction(() => window.lazyLoaded === true);
  const at = await page.evaluate(() => {
    const o = actOrigin('Tokio') || places.find((p) => clean(p.name) === 'Tokio');
    return { lat: o.lat, lng: o.lng };
  });
  const x = Math.floor(((at.lng + 180) / 360) * N),
    y = Math.floor(((1 - Math.asinh(Math.tan((at.lat * Math.PI) / 180)) / Math.PI) / 2) * N);
  const id = await page.evaluate(([a, b]) => placeSources._test.tileId(14, a, b), [x, y]);
  archive = pmtiles([[id, mvt([{ px: 2048, py: 2048, props: place('Menya Test', 'food_and_drink/restaurant/asian_restaurant/ramen_restaurant') }, { px: 2048, py: 2000, props: place('ATM Test', 'services_and_business/atm') }])]]); // prettier-ignore
  await go('view-activities', 'Aktivitäten');
  await page.evaluate(() => setFilter('Tokio'));
  await page.waitForFunction(() => acts.some((a) => a.title === 'Hinode Garden'));
  const g = await page.evaluate(() => acts.find((a) => a.title === 'Hinode Garden'));
  assert.equal(g.wikidata, 'Q77');
  assert.match(g.imgUrl, /Garten\.jpg/);
  await page.waitForFunction(() => !catsLoading.size && !Object.keys(actsFill).length);
  assert.equal(asked, 0); // ohne Tippen keine großen Daten
  await page.locator('.load-more-footer').click();
  await page.waitForFunction(() => acts.some((a) => a.title === 'Menya Test'));
  assert.deepEqual(await page.evaluate(() => { const a = acts.find((x) => x.title === 'Menya Test'); return [a.type, a.topPlace, a.cuisine]; }), ['🍣 Restaurant', 'Tokio', ['Ramen']]); // prettier-ignore
  assert.equal(await page.evaluate(() => acts.some((a) => a.title === 'ATM Test')), false);
  assert.ok(asked > 2);
  assert.deepEqual(errors, []);
});

t(
  'Unterkunft ändern: OK liegt in der Karte und reagiert auf Tippen, Enter speichert auch',
  async () => {
    const seed = FIXTURE();
    await open(seed);
    await go('view-places', 'Stationen');
    const id = await page.evaluate(() => {
      const p = places[0];
      Object.assign(p, { hotel: 'Unterkunft in Asahikawa', hotelAddress: '4-chome-1-18 Nagayama 4 Jo', hotelLat: 35.69, hotelLng: 139.7 }); // prettier-ignore
      openStations.add(Number(p.id));
      renderPlaces();
      return p.id;
    });
    const row = page.locator('.place-card.is-open .hotel-row-btn').first(),
      wrap = page.locator(`#hotel-edit-${id}`),
      ok = wrap.locator('.hotel-save-btn');
    await row.click();
    assert.equal(await row.isVisible(), false); // das Feld ersetzt die Zeile
    const box = await ok.boundingBox(),
      card = await page.locator('.place-card.is-open').first().boundingBox();
    assert.ok(box.x + box.width <= card.x + card.width, 'OK ragt aus der Karte');
    // Unverändert: nur schließen, Marker und Adresse bleiben. click() scheitert, wenn etwas darüber liegt
    await ok.click({ timeout: 3000 });
    assert.equal(await wrap.isVisible(), false);
    assert.deepEqual(await page.evaluate(() => [places[0].hotelLat, places[0].hotelAddress]), [35.69, '4-chome-1-18 Nagayama 4 Jo']); // prettier-ignore
    await row.click();
    await page.fill(`#hi-${id}`, 'Hotel Neu');
    await ok.click({ timeout: 3000 });
    assert.equal(await page.evaluate(() => places[0].hotel), 'Hotel Neu');
    await page.evaluate(() => renderPlaces());
    await row.click();
    await page.fill(`#hi-${id}`, 'Hotel Enter');
    await page.press(`#hi-${id}`, 'Enter');
    assert.equal(await page.evaluate(() => places[0].hotel), 'Hotel Enter');
    assert.deepEqual(errors, []);
  },
);

t('Sprache: neue Nutzer starten auf Englisch, wer schon Daten hat, behält Deutsch', async () => {
  await open({});
  assert.equal(await page.evaluate(() => localStorage.tp_lang), 'en');
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
  assert.equal(await page.getAttribute('link[rel="manifest"]', 'href'), 'manifest.en.json');
  await go('view-settings', '');
  assert.equal(await page.locator('#set-lang').innerText(), 'Language');
  assert.deepEqual(await page.locator('#langSwitcher button').allInnerTexts(), ['Deutsch', 'English', '日本語']); // prettier-ignore
  assert.equal(await page.getAttribute('[data-lang="en"]', 'aria-pressed'), 'true');
  await ctx.close();
  await open(); // vorhandene Reisedaten, noch keine Sprache gewählt
  assert.equal(await page.evaluate(() => localStorage.tp_lang), 'de');
  await go('view-settings', '');
  assert.equal(await page.locator('#set-lang').innerText(), 'Sprache');
  assert.deepEqual(errors, []);
});

t('Sprache: Japanisch in den Einstellungen, bleibt nach Neuladen und Zurücksetzen', async () => {
  const seed = FIXTURE();
  seed.tp_acts = JSON.stringify([{ id: 1, topPlace: 'Tokio', type: '🏯 Sehenswürdigkeit', title: 'Senso-ji', titleDe: 'Sensō-ji-Tempel', titleJa: '浅草寺', desc: 'Der älteste Tempel der Stadt.', descJa: '東京都内最古の寺です。', descDe: true, lat: 35.71, lng: 139.79, favorite: true, imgTried: Date.now() }]); // prettier-ignore
  await open(seed);
  await go('view-settings', '');
  await page.locator('#langSwitcher [data-lang="ja"]').click();
  await page.waitForFunction(() => document.getElementById('set-lang').textContent === '言語');
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'ja');
  const text = () => page.evaluate(() => document.querySelector('.view.active').innerText);
  await go('view-places', '');
  assert.match(await text(), /泊/);
  assert.doesNotMatch(await text(), /Nächte|Unterkunft|nights/);
  await go('view-activities', '');
  await page.evaluate(() => setFilter('Tokio'));
  assert.match(await text(), /浅草寺/);
  assert.match(await text(), /東京都内最古の寺です。/);
  assert.match(await text(), /観光スポット/);
  assert.equal(await page.evaluate(() => countryText('Italien')), 'イタリア');
  assert.equal(await page.evaluate(() => canonCountry('日本')), 'Japan');
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#set-p-legal a')].map((a) => a.getAttribute('href'))), ['privacy-ja.html', 'terms-ja.html', 'legal-notice-ja.html']); // prettier-ignore
  // Übersetzer: in Japan auf Japanisch hilft Englisch als zweite Sprache
  assert.deepEqual(await page.evaluate(() => [ttTarget(), document.getElementById('ttFrom').textContent]), ['en', '日本語']); // prettier-ignore
  await page.reload();
  await page.waitForFunction(() => document.getElementById('set-lang')?.textContent === '言語');
  page.on('dialog', (d) => d.accept());
  await page.evaluate(() => appReset());
  assert.equal(await page.evaluate(() => localStorage.tp_lang), 'ja');
  assert.deepEqual(errors, []);
});

t('Zahlen: Anzeige und Eingabe folgen der Sprache', async () => {
  await open();
  const run = () => page.evaluate(() => [fmtEuro(1234.5).replace(/\u00a0/g, ' '), parseDeNumber('1.234'), parseDeNumber('1,234'), parseDeNumber('1,234.50'), parseDeNumber('12,5')]); // prettier-ignore
  assert.deepEqual(await run(), ['1.234,50 €', 1234, 1.234, 1234.5, 12.5]);
  await page.evaluate(() => setLanguage('en'));
  assert.deepEqual(await run(), ['€1,234.50', 1.234, 1234, 1234.5, 12.5]);
});

t(
  'Zurück: schließt zuerst Fenster und Menü, dann die vorige Ansicht, zuletzt die App',
  async () => {
    await open();
    const view = () => page.evaluate(() => document.querySelector('.view.active').id);
    const dialogs = () => page.evaluate(() => document.querySelectorAll('dialog[open]').length);
    const back = async (cond, arg) => {
      await page.goBack();
      await page.waitForFunction(cond, arg);
    };
    const isView = (id) => document.querySelector('.view.active').id === id;
    await go('view-dayplan', 'Tagesplan');
    await go('view-budget', 'Reisekosten');
    await page.evaluate(() => openBudgetModal());
    await back(() => !document.querySelector('dialog[open]'));
    assert.equal(await view(), 'view-budget'); // dahinter bleibt alles stehen
    // Fenster von Hand geschlossen: der nächste Schritt geht zur vorigen Ansicht, nicht ins Leere
    await page.evaluate(() => openBudgetModal());
    await page.keyboard.press('Escape');
    assert.equal(await dialogs(), 0);
    await page.waitForFunction(() => history.state.tpd === 2);
    await page.click('#menuBtn');
    await page.waitForFunction(() => history.state.tpd === 3);
    await back(() => !document.getElementById('app').classList.contains('menu-open'));
    assert.equal(await view(), 'view-budget');
    await back(isView, 'view-dayplan');
    await back(isView, 'view-home');
    await page.waitForFunction(() => history.state.tpd === 0);
    // Direkt zur Startseite: Der Weg beginnt neu, Zurück verlässt dann die App
    await go('view-map', 'Karte');
    await go('view-todos', 'ToDos');
    await page.waitForFunction(() => history.state.tpd === 2);
    await page.evaluate(() => switchView('view-home', 'Start'));
    await page.waitForFunction(() => history.state.tpd === 0);
    assert.equal(await page.evaluate(() => window.appBack()), false);
    // Android fragt dieselbe Funktion: Packliste, Fenster über Fenster
    await page.evaluate(() => (openPackSheet(), switchView));
    assert.deepEqual(await page.evaluate(() => [appBack(), isPackSheetOpen(), appBack()]), [true, false, false]); // prettier-ignore
    await page.evaluate(() => {
      openActDayPicker(acts[0].id);
      openBudgetModal();
    });
    assert.equal(await page.evaluate(() => (appBack(), document.querySelector('dialog[open]').id)), 'modal-actday'); // prettier-ignore
    assert.deepEqual(await page.evaluate(() => [appBack(), appBack()]), [true, false]);
    // Neuladen mitten im Weg: Zurück führt weiter zur Startseite
    await go('view-dayplan', 'Tagesplan');
    await page.waitForFunction(() => history.state.tpd === 1);
    await page.reload();
    await page.waitForFunction(() => window.lazyLoaded === true);
    assert.equal(await view(), 'view-dayplan');
    await back(isView, 'view-home');
    assert.deepEqual(errors, []);
  },
);

t('Entwürfe: Getipptes steht nach dem Schließen wieder da, auch nach Neuladen', async () => {
  const seed = FIXTURE();
  seed.tp_start = day(-1);
  await open(seed);
  await go('view-journal', 'Tagebuch');
  await page.evaluate(() => openJournalModal());
  assert.equal(await page.locator('#modal-journal .draft-note').count(), 0);
  await page.fill('#j-text', 'Langer Text');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'); // prettier-ignore
  await page.setInputFiles('#jp-file', { name: 'a.png', mimeType: 'image/png', buffer: png });
  await page.locator('#jp-photo-edit .jp-thumb-wrap').waitFor();
  await page.keyboard.press('Escape');
  await page.reload();
  await page.waitForFunction(() => window.lazyLoaded === true);
  await page.evaluate(() => openJournalModal());
  assert.equal(await page.inputValue('#j-text'), 'Langer Text');
  assert.equal(await page.locator('#jp-photo-edit .jp-thumb-wrap').count(), 1);
  assert.match(
    await page.locator('#modal-journal .draft-note').innerText(),
    /Nicht gespeicherter Entwurf/,
  );
  await page.evaluate(() => saveJournalEntry());
  const j = await page.evaluate(() => journal.find((e) => e.text === 'Langer Text'));
  assert.equal(j.photos.length, 1);
  await page.waitForFunction(() => document.querySelector('.jp-hero img')?.naturalWidth > 0); // Foto noch da
  await page.evaluate(() => openJournalModal());
  assert.equal(await page.inputValue('#j-text'), '');
  // Verwerfen stellt das leere Fenster wieder her
  await page.fill('#j-text', 'Weg damit');
  await page.keyboard.press('Escape');
  await page.evaluate(() => openJournalModal());
  await page.click('.draft-note button');
  assert.equal(await page.inputValue('#j-text'), '');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => localStorage.getItem('tp_drafts')), null);
  // Ausgabe: neue und bestehende haben getrennte Entwürfe; ohne Änderung entsteht keiner
  await page.evaluate(() => openBudgetModal());
  await page.fill('#b-amount', '12,50');
  await page.click('#b-cat-chips [data-cat="Transport"]');
  await page.click('#modal-budget .dialog-actions .btn-secondary');
  await page.evaluate(() => openBudgetModal(budget.entries[0].id));
  assert.notEqual(await page.inputValue('#b-amount'), '12,50');
  await page.keyboard.press('Escape');
  await page.evaluate(() => openBudgetModal());
  assert.equal(await page.inputValue('#b-amount'), '12,50');
  assert.equal(await page.locator('#b-cat-chips [aria-checked="true"]').getAttribute('data-cat'), 'Transport'); // prettier-ignore
  await page.evaluate(() => addBudgetEntry());
  await page.evaluate(() => openBudgetModal());
  assert.equal(await page.inputValue('#b-amount'), '');
  await page.keyboard.press('Escape');
  // Aufgabe
  await go('view-todos', 'ToDos');
  await page.click('#todoNewBtn');
  await page.fill('#todo-text', 'Adapter kaufen');
  await page.fill('#todo-due', day(1));
  await page.fill('#todo-time', '10:00');
  await page.keyboard.press('Escape');
  await page.click('#todoNewBtn');
  assert.deepEqual(
    [
      await page.inputValue('#todo-text'),
      await page.inputValue('#todo-due'),
      await page.inputValue('#todo-time'),
    ],
    ['Adapter kaufen', day(1), '10:00'],
  );
  await page.click('#todoSaveBtn');
  await page.click('#todoNewBtn');
  assert.equal(await page.inputValue('#todo-text'), '');
  // Entwürfe bleiben auf dem Gerät
  assert.equal(await page.evaluate(() => EXPORT_KEYS.includes('tp_drafts')), false);
  assert.deepEqual(errors, []);
});

t(
  'Aktivitäten: gewählte Station, Art und Suche bleiben beim Seitenwechsel und Neuladen',
  async () => {
    await open();
    await go('view-activities', 'Aktivitäten');
    const cities = await page.locator('#activityFilters [data-city]').evaluateAll((b) => b.map((x) => x.dataset.city)); // prettier-ignore
    const pick = cities.at(-1);
    await page.evaluate((c) => (setFilter(c), setTypeFilter('🏯 Sehenswürdigkeit')), pick);
    const now = () => page.evaluate(() => [currentFilter, currentTypeFilter]);
    await go('view-map', 'Karte');
    await go('view-activities', 'Aktivitäten');
    assert.deepEqual(await now(), [pick, '🏯 Sehenswürdigkeit']);
    await page.reload();
    await page.waitForFunction(() => window.lazyLoaded === true);
    assert.deepEqual(await now(), [pick, '🏯 Sehenswürdigkeit']);
    // An der nächsten Station gilt wieder die Vorauswahl
    await page.evaluate(() => {
      switchView('view-home');
      currentStationCity = () => 'Osaka';
      switchView('view-activities');
    });
    assert.equal((await now())[0], 'Osaka');
    assert.deepEqual(errors, []);
  },
);

t('Tippflächen: in jeder Ansicht mindestens 44 px hoch und breit', async () => {
  const seed = FIXTURE();
  seed.tp_start = day(-1);
  await open(seed);
  const small = {};
  for (const v of [
    'home',
    'places',
    'activities',
    'dayplan',
    'currency',
    'budget',
    'phrases',
    'journal',
    'emergency',
    'todos',
    'documents',
    'settings',
  ]) {
    await go('view-' + v, v);
    await page.waitForTimeout(150);
    const list = await page.evaluate((v) => {
      const size = (x) => {
        const r = x.getBoundingClientRect();
        let [w, h] = [r.width, r.height];
        for (const p of ['::before', '::after']) {
          const a = getComputedStyle(x, p);
          if (a.content === 'none' || a.position !== 'absolute') continue;
          w = Math.max(w, parseFloat(a.width) || 0);
          h = Math.max(h, parseFloat(a.height) || 0);
        }
        return [Math.round(w), Math.round(h)];
      };
      return [
        ...document.querySelectorAll(
          `#view-${v} :is(button, a[href], summary, select, input:not([type=checkbox], [type=radio]))`,
        ),
      ]
        .filter(
          (x) =>
            x.checkVisibility({ visibilityProperty: true }) &&
            x.getBoundingClientRect().height &&
            !x.closest('details:not([open]) > :not(summary)') &&
            !x.closest('p'),
        ) // Verweise im Fließtext sind ausgenommen
        .map((x) => [String(x.className || x.id || x.tagName).slice(0, 40), ...size(x)])
        .filter(([, w, h]) => w < 43 || h < 43)
        .map(String);
    }, v);
    if (list.length) small[v] = [...new Set(list)];
  }
  assert.deepEqual(small, {});
});

t(
  'App-Symbol: Startaktionen öffnen Ausgabe, Tagebuch und Ansicht; Unbekanntes tut nichts',
  async () => {
    await open();
    const url = page.url().split('?')[0];
    for (const [q, view, dlg] of [
      ['action=expense', 'view-budget', 'modal-budget'],
      ['action=journal', 'view-journal', 'modal-journal'],
      ['view=dayplan', 'view-dayplan', ''],
    ]) {
      await page.goto(`${url}?${q}`);
      await page.waitForFunction(() => window.lazyLoaded === true);
      await page.waitForFunction((v) => document.querySelector('.view.active').id === v, view);
      if (dlg) await page.waitForFunction((d) => document.getElementById(d).open, dlg);
      else assert.equal(await page.locator('dialog[open]').count(), 0);
      assert.equal(new URL(page.url()).search, '');
    }
    assert.equal(await page.locator('#jp-photos-group').count(), 0); // Dokument neu geladen, Fenster zu
    assert.equal(await page.evaluate(() => launchAction('constructor')), false);
    assert.deepEqual(errors, []);
  },
);

t('Tagesplan: keine Uhrzeiten, Hinweis nur bei zu vielen Zielen und im Dunkeln', async () => {
  const seed = FIXTURE();
  const act = (id, title, time = '') => ({ id, topPlace: 'Tokio', type: '🏯 Sehenswürdigkeit', title, desc: '', lat: 35.6955 + id * 0.004, lng: 139.7006, favorite: true, day: day(3), dayOrder: id, time, stayMin: 30 }); // prettier-ignore
  seed.tp_plan = '[]';
  seed.tp_acts = JSON.stringify([act(1, 'Museum A', '18:30'), act(2, 'Museum B', '10:00')]);
  await open(seed);
  await go('view-dayplan', 'Tagesplan');
  await pickDay(day(3));
  const card = dayCard(day(3));
  assert.equal(await card.locator('.dc-line').count(), 0);
  assert.doesNotMatch(await card.innerText(), /\d\d:\d\d/);
  // Früher gespeicherte Uhrzeiten zählen nicht mehr für die Reihenfolge, bleiben aber in den Daten
  assert.deepEqual(await card.locator('.dayplan-item-title').allInnerTexts(), [
    'Museum A',
    'Museum B',
  ]);
  await page.evaluate((d) => {
    for (let i = 3; i < 8; i++)
      acts.push({
        ...acts[0],
        id: i,
        title: 'Museum ' + i,
        lat: 35.6955 + i * 0.004,
        dayOrder: i,
        day: d,
      });
    acts.push({ ...acts[0], id: 9, title: 'Aussichtspunkt', lat: 35.74, dayOrder: 9, day: d });
    saveData();
    renderDayPlan();
  }, day(3));
  assert.match(await card.locator('.dc-line').innerText(), /Viel für einen Tag/);
  assert.match(
    await card.locator('.dayplan-item', { hasText: 'Aussichtspunkt' }).innerText(),
    /schon dunkel/,
  );
  assert.doesNotMatch(await card.innerText(), /\d\d:\d\d/);
  assert.deepEqual(
    await page.evaluate(() =>
      JSON.parse(localStorage.tp_acts)
        .slice(0, 2)
        .map((a) => [a.time, a.stayMin]),
    ),
    [
      ['18:30', 30],
      ['10:00', 30],
    ],
  );
  // Eigener Punkt und Aktivität bearbeiten: ohne Uhrzeit und Aufenthalt
  await page.evaluate(() => openPlanModal());
  assert.doesNotMatch(await page.locator('#modal-plan').innerText(), /Aufenthalt|Uhrzeit/);
  await page.evaluate(() => document.getElementById('modal-plan').close());
  await page.evaluate(() => openEditActivity(1));
  assert.doesNotMatch(await page.locator('#modal-activity').innerText(), /Uhrzeit/);
  await page.click('#a-save');
  assert.equal(await page.evaluate(() => acts.find((a) => a.id === 1).time), '18:30');
  assert.deepEqual(errors, []);
});

t('Einplanen: Ziele gleich nebenan lassen sich mit einplanen', async () => {
  const seed = FIXTURE();
  const act = (id, title, lat, type = '🏯 Sehenswürdigkeit') => ({ id, topPlace: 'Tokio', type, title, desc: '', lat, lng: 139.7 }); // prettier-ignore
  seed.tp_acts = JSON.stringify([
    act(1, 'Shirahige-Wasserfall', 35.7),
    act(2, 'Fudo-Fall', 35.7045),
    act(3, 'Weit weg', 35.75),
    act(4, 'Kiosk', 35.7001, '🛍️ Shopping'),
  ]);
  await open(seed);
  await page.evaluate(() => openActDayPicker(1));
  const rows = page.locator('.actday-near-row');
  assert.deepEqual(
    (await rows.allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim()),
    ['Fudo-Fall 500 m'],
  );
  await rows.locator('input').check();
  await page.click('#actday-save');
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.tp_acts).map((a) => [a.id, !!(a.favorite && a.day)]),
  );
  assert.deepEqual(saved.sort((x, y) => x[0] - y[0]), [[1, true], [2, true], [3, false], [4, false]]); // prettier-ignore
  assert.match(await page.locator('#toast').innerText(), /2 Ziele am/);
  assert.deepEqual(errors, []);
});

t('Passwort festlegen: Stärke wird angezeigt, schwache Passwörter bleiben möglich', async () => {
  await open(FIXTURE());
  await page.evaluate(() => {
    window.__pw = tripVault.askPassword({ title: 'Test', confirm: true });
  });
  const meter = page.locator('#vault-pw-meter');
  assert.equal(await meter.isVisible(), false);
  await page.fill('#vault-pw-1', 'Sommer2026!');
  assert.match(await meter.innerText(), /Schwach/);
  await page.fill('#vault-pw-1', 'korrekt pferd batterie heftklammer');
  assert.match(await meter.innerText(), /Stark/);
  await page.fill('#vault-pw-1', 'Sommer2026!');
  await page.fill('#vault-pw-2', 'Sommer2026!');
  await page.click('#vault-pw-ok');
  assert.equal(await page.evaluate(() => window.__pw), 'Sommer2026!');
  // Beim Eingeben eines bestehenden Passworts erscheint kein Hinweis
  await page.evaluate(() => {
    window.__pw = tripVault.askPassword({ title: 'Test' });
  });
  await page.fill('#vault-pw-1', 'alt');
  assert.equal(await meter.isVisible(), false);
  await page.click('#vault-pw-ok');
  assert.equal(await page.evaluate(() => window.__pw), 'alt');
  assert.deepEqual(errors, []);
});

t('Aktivitäten: lange Liste baut Karten erst beim Scrollen, beim Start gar keine', async () => {
  const seed = FIXTURE();
  seed.tp_imgfix_v1 = '1';
  seed.tp_acts = JSON.stringify(
    Array.from({ length: 50 }, (_, i) => ({ id: 1000 + i, topPlace: 'Tokio', type: '🏯 Sehenswürdigkeit', title: `Sicht ${String.fromCharCode(65 + (i % 26))}${i}`, desc: 'Ein Ort mit einer kurzen Beschreibung.', descDe: true, manual: true, lat: 35.69 + (i % 10) * 0.004, lng: 139.7 + Math.floor(i / 10) * 0.006 })), // prettier-ignore
  );
  await open(seed);
  const cards = () => page.locator('#activitiesList .act-card').count();
  assert.equal(await cards(), 0, 'beim Start wird die unsichtbare Liste nicht gebaut');
  await go('view-activities', 'Aktivitäten');
  await page.evaluate(() => setFilter('Tokio'));
  const first = await cards();
  assert.ok(first >= 16 && first < 50, `zuerst nur ein Teil (${first})`);
  assert.equal(await page.locator('.load-more-footer').count(), 0);
  // Bis zum Ende scrollen: alle Karten, in gleicher Reihenfolge, ohne Doppelte, dann erst der Knopf
  await page.waitForFunction(() => {
    const l = document.getElementById('activitiesList');
    l.scrollTop = l.scrollHeight;
    return !!l.querySelector('.load-more-footer');
  });
  const ids = await page.$$eval('#activitiesList .act-card', (n) => n.map((c) => c.dataset.actId));
  assert.equal(ids.length, 50);
  assert.equal(new Set(ids).size, 50);
  // Neuaufbau (z. B. nachgeladene Bewertung) behält Umfang und Stelle
  const kept = await page.evaluate(async () => {
    const l = document.getElementById('activitiesList');
    const before = l.scrollTop;
    renderActs();
    await new Promise((r) => requestAnimationFrame(r));
    return [Math.abs(l.scrollTop - before) < 5, l.querySelectorAll('.act-card').length];
  });
  assert.deepEqual(kept, [true, 50]);
  // Suche findet auch eine Aktivität, deren Karte noch nicht gebaut war
  await page.reload();
  await page.waitForFunction(() => window.lazyLoaded === true);
  await go('view-activities', 'Aktivitäten');
  await page.evaluate(() => {
    const s = document.getElementById('actSearch');
    s.value = 'Sicht X49';
    s.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForFunction(
    () => document.querySelectorAll('#activitiesList .act-card').length === 1,
  );
  assert.deepEqual(errors, []);
});

t('Sprache: Englisch wird nur bei Bedarf geladen, Umschalten geht ohne Neuladen', async () => {
  await open(FIXTURE());
  assert.deepEqual(await page.evaluate(() => Object.keys(self.I18N_DICTS)), ['de']);
  await page.evaluate(() => setLanguage('en'));
  assert.equal(await page.evaluate(() => _t('todos.new')), 'New task');
  await page.reload();
  await page.waitForFunction(() => window.lazyLoaded === true);
  assert.equal(await page.evaluate(() => _t('todos.new')), 'New task');
  assert.deepEqual((await page.evaluate(() => Object.keys(self.I18N_DICTS))).sort(), ['de', 'en']);
  assert.deepEqual(errors, []);
});

t(
  'Reisekosten: leer nur der Einstieg, Kategorien nach „Budget festlegen“ oder erster Ausgabe',
  async () => {
    const seed = FIXTURE();
    delete seed.tp_budget;
    await open(seed);
    await go('view-budget', 'Reisekosten');
    assert.doesNotMatch(await page.locator('#view-budget').innerText(), /0,00/);
    await page.locator('.budget-blank button').click();
    assert.equal(await page.locator('.budget-cats .budget-cat').count(), 5);
    assert.deepEqual(errors, []);
  },
);

t('Reisekosten: Rest zuerst, nach Tag gruppiert, Antippen bearbeitet und löscht', async () => {
  const seed = FIXTURE();
  const E = (id, desc, amount, cat, d, o = {}) => ({ id, desc, amount, cat, date: d, place: '', cur: 'EUR', origAmount: amount, ...o }); // prettier-ignore
  seed.tp_travelers = '[]';
  seed.tp_budget = JSON.stringify({
    budget: { Hotel: 1000, Essen: 500 },
    entries: [
      E('a', 'Hotel Tokio', 412, 'Hotel', day(-1)),
      E('b', 'Ramen', 18.4, 'Essen', day(0), {
        cur: 'JPY',
        origAmount: 3000,
        place: 'Alte Station',
      }),
      E('c', 'Konbini', 9.2, 'Essen', day(0)),
      E('d', 'Alt', 5, 'Sonstiges', ''),
    ],
  });
  await open(seed);
  await go('view-budget', 'Reisekosten');
  const head = () => page.locator('#budgetHead').innerText();
  assert.match(await head(), /Noch übrig\s+1\.055,40\s€\s+444,60\s€ von 1\.500,00\s€ ausgegeben/);
  assert.equal(await page.locator('.budget-bar i').count(), 4); // Hotel, Essen, Unbekanntes, Rest
  const days = (await page.locator('.budget-day-head').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')); // prettier-ignore
  assert.deepEqual(days, ['Heute 27,60 €', 'Gestern 412,00 €', 'Ohne Datum 5,00 €']);
  assert.equal(await page.locator('#budgetEntries .del-btn').count(), 0);
  // Bearbeiten: alles vorbelegt; ohne Änderung am Betrag bleibt der damalige Euro-Wert
  await page.click('.budget-e-open[data-id="b"]');
  assert.equal(await page.locator('#modal-budget-title').innerText(), 'Ausgabe bearbeiten');
  const form = await page.evaluate(() => ['b-amount', 'b-cur', 'b-cat', 'b-place', 'b-desc', 'b-date'].map((i) => document.getElementById(i).value)); // prettier-ignore
  assert.deepEqual(form, ['3000', 'JPY', 'Essen', 'Alte Station', 'Ramen', day(0)]);
  await page.fill('#b-desc', 'Ramen Baikoken');
  await page.click('#modal-budget .dialog-actions .btn:not(.btn-secondary)');
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('tp_budget')).entries);
  const b = (await stored()).find((x) => x.id === 'b');
  assert.deepEqual([b.desc, b.amount, b.origAmount, b.cur, b.place], ['Ramen Baikoken', 18.4, 3000, 'JPY', 'Alte Station']); // prettier-ignore
  assert.equal((await stored()).length, 4);
  // Unbekannte Kategorie und fehlendes Datum überstehen das Bearbeiten
  await page.click('.budget-e-open[data-id="d"]');
  await page.click('#modal-budget .dialog-actions .btn:not(.btn-secondary)');
  const d = (await stored()).find((x) => x.id === 'd');
  assert.deepEqual([d.cat, d.date, d.amount], ['Sonstiges', '', 5]);
  // Löschen aus dem Dialog, rückgängig
  await page.click('.budget-e-open[data-id="c"]');
  await page.click('#bDeleteBtn');
  assert.equal((await stored()).length, 3);
  await page.locator('#toast button').click();
  assert.equal((await stored()).length, 4);
  // Neue Ausgabe: leer, ohne Löschen; Überschreitung steht oben
  await page.evaluate(() => openBudgetModal());
  assert.equal(await page.locator('#bDeleteBtn').isVisible(), false);
  assert.equal(await page.locator('#modal-budget-title').innerText(), 'Ausgabe hinzufügen');
  assert.equal(await page.inputValue('#b-amount'), '');
  await page.evaluate(() => closeDialog(document.querySelector('#modal-budget .btn')));
  await page.click('.budget-cat-toggle[data-cat="Hotel"]');
  await page.fill('.budget-cat[data-catrow="Hotel"] input', '100');
  assert.match(await head(), /Noch übrig\s+155,40/); // schon beim Tippen
  await page.fill('.budget-cat[data-catrow="Hotel"] input', '');
  await page.click('.budget-cat-toggle[data-cat="Essen"]');
  await page.fill('.budget-cat[data-catrow="Essen"] input', '20');
  assert.match(await head(), /Über dem Budget\s+424,60/);
  assert.deepEqual(errors, []);
});

t('Tagebuch: Foto groß, Ort und Temperatur, Menü mit Bearbeiten und Löschen', async () => {
  const seed = FIXTURE();
  seed.tp_start = day(-1);
  seed.tp_journal = JSON.stringify([
    { id: 'j1', date: day(-1), text: 'Ohne Foto', place: 'Tokio', photos: [] },
    { id: 'j2', date: day(0), text: 'Mit Fotos', place: 'Tokio', photos: ['pfoto0001', 'pfoto0002'], lat: 35.7, lng: 139.7, locSrc: 'gps' }, // prettier-ignore
  ]);
  await open(seed);
  await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 1200;
    c.height = 800;
    c.getContext('2d').fillRect(0, 0, 9, 9);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg'));
    c.width = 90;
    c.height = 60;
    const thumb = await new Promise((r) => c.toBlob(r, 'image/jpeg'));
    await new Promise((res) => {
      const q = indexedDB.open('jp26_journal_photos', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('photos', { keyPath: 'id' });
      q.onsuccess = () => {
        const tx = q.result.transaction('photos', 'readwrite');
        ['pfoto0001', 'pfoto0002'].forEach((id) => tx.objectStore('photos').put({ id, blob, thumb, w: 1200, h: 800, created: 1 })); // prettier-ignore
        tx.oncomplete = () => (q.result.close(), res());
      };
    });
  });
  await go('view-journal', 'Tagebuch');
  const card = page.locator('.journal-entry').first();
  assert.match(await card.innerText(), /^\s*Heute\s+Tokio\s+Mit Fotos/);
  await page.waitForFunction(() => document.querySelector('.jp-hero img')?.naturalWidth === 1200);
  assert.equal(await card.locator('.jp-strip .jp-thumb-btn').count(), 1);
  assert.equal(await page.locator('.journal-entry').nth(1).locator('.jp-hero').count(), 0);
  assert.match(await page.locator('#journalList > :last-child').innerText(), /Reise-Rückschau/);
  // Menü: bearbeiten, Karte, löschen
  await card.locator('.journal-more summary').click();
  assert.deepEqual((await card.locator('.att-menu-list button').allInnerTexts()).map((x) => x.trim()), ['Bearbeiten', 'Auf der Karte zeigen', 'Löschen']); // prettier-ignore
  await card.locator('.att-menu-list button').first().click();
  await page.waitForFunction(() => document.getElementById('modal-journal').open);
  assert.equal(await card.locator('details[open]').count(), 0);
  await page.evaluate(() => document.getElementById('modal-journal').close());
  // Neuer Eintrag von heute merkt sich die Temperatur aus dem Wetter
  await page.evaluate(() => {
    window.weatherFeature.tempFor = () => -8;
    openJournalModal();
  });
  await page.fill('#j-text', 'Kalt');
  await page.fill('#j-place', 'Tokio');
  await page.evaluate(() => saveJournalEntry());
  assert.match(
    await page.locator('.journal-entry', { hasText: 'Kalt' }).innerText(),
    /Tokio · −8°/,
  );
  assert.deepEqual(errors, []);
});

t('Leere ToDos und Dokumente: Vorschläge passend zur Reise, ein Tipp übernimmt sie', async () => {
  const seed = FIXTURE();
  seed.tp_todos = '{}';
  await open(seed);
  await go('view-todos', 'ToDos');
  const rows = () => page.locator('[data-todo-add] b').allInnerTexts();
  const first = await rows();
  for (const x of ['Einreisebestimmungen prüfen', 'Führerschein für den Mietwagen prüfen', 'Backup erstellen']) assert.ok(first.includes(x), `${x}: ${first}`); // prettier-ignore
  assert.ok(
    first.some((x) => /^Mietwagen nach Osaka buchen$/.test(x)),
    String(first),
  );
  await page.click('[data-todo-add="Einreisebestimmungen prüfen"]');
  assert.match(await page.locator('.todo-list').innerText(), /Einreisebestimmungen prüfen/);
  assert.ok(!(await rows()).includes('Einreisebestimmungen prüfen'));
  assert.equal((await rows()).length, first.length - 1);
  // Beim nächsten Öffnen steht nur die eigene Liste da
  await go('view-documents', 'Dokumente');
  assert.match(
    await page.locator('.doc-note').innerText(),
    /^\s*Verschlüsselt und offline verfügbar\s*$/,
  );
  await page.click('.doc-note summary');
  assert.match(
    await page.locator('.doc-note').innerText(),
    /Originale trotzdem sicher aufbewahren/,
  );
  await page.locator('[data-doc-add]', { hasText: 'Führerschein' }).click();
  assert.deepEqual(await page.evaluate(() => [document.getElementById('doc-title').value, document.getElementById('doc-cat').value]), ['Führerschein', 'passport']); // prettier-ignore
  await page.evaluate(() => document.getElementById('modal-doc').close());
  await go('view-todos', 'ToDos');
  assert.equal((await rows()).length, 0);
  assert.deepEqual(errors, []);
});

t(
  'Kleine Korrekturen: Währungsrechner startet mit 1.000 Yen, Bewertungszeile bleibt einzeilig',
  async () => {
    await open();
    await page.evaluate(() => {
      fxFrom = 'JPY';
      fxTo = 'EUR';
      document.getElementById('fxFromAmt').value = '';
      fxSeedAmount();
    });
    assert.equal(await page.inputValue('#fxFromAmt'), '1000');
    await page.evaluate(() => {
      fxFrom = 'EUR';
      document.getElementById('fxFromAmt').value = '';
      fxSeedAmount();
    });
    assert.equal(await page.inputValue('#fxFromAmt'), '1');
    const id = await page.evaluate(() => acts[0].id);
    await page.evaluate((i) => poiSheet.openAct(i), id);
    const h = await page.locator('.rt-sheet .rt-line > span').first().evaluate((e) => e.getBoundingClientRect().height); // prettier-ignore
    assert.ok(h < 30, `Höhe ${h}`);
    assert.deepEqual(errors, []);
  },
);

t('Falsches Bild: anderes Foto aussuchen, Wahl bleibt, ohne Bild und rückgängig', async () => {
  const seed = FIXTURE();
  const old = 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/11/Weihnachtsbaum.jpg/960px-Weihnachtsbaum.jpg'; // prettier-ignore
  seed.tp_acts = JSON.stringify([
    { id: 21, topPlace: 'Tokio', type: '🏯 Sehenswürdigkeit', title: 'Christmas tree', orig: 'クリスマスの木', desc: 'Ein einzelner Baum auf einem Feld im Schnee.', descDe: true, srcV: 99, lat: 35.6966, lng: 139.7016, imgUrl: old }, // prettier-ignore
  ]);
  seed.tp_imgfix_v1 = '1';
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'); // prettier-ignore
  const file = (n, i) => ({ title: `File:${n}.jpg`, index: i, imageinfo: [{ mime: 'image/jpeg', thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/2/22/${n}.jpg/960px-${n}.jpg` }] }); // prettier-ignore
  await open(seed, {
    beforeGoto: async (p) => {
      await p.route(/(upload|thumb)\.wikimedia\.org/, (r) =>
        r.fulfill({ contentType: 'image/png', body: png }),
      );
      await p.route(/commons\.wikimedia\.org\/w\/api/, (r) =>
        r.fulfill({
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          body: JSON.stringify({ query: { pages: [file('Weihnachtsbaum', 1), file('Biei_Tree', 2), file('Flag_of_Japan', 3)] } }), // prettier-ignore
        }),
      );
    },
  });
  const get = () => page.evaluate(() => { const a = JSON.parse(localStorage.tp_acts).find((x) => x.id === 21); return [a.imgUrl, a.imgPick]; }); // prettier-ignore
  await go('view-activities', 'Aktivitäten');
  await page.evaluate(() => setFilter('Tokio'));
  const card = page.locator('.act-card', { hasText: 'Christmas tree' });
  const openPick = async () => {
    await card.locator('.act-more summary').click();
    await card.locator('.btn-img-act').click();
    await page.waitForFunction(() => document.getElementById('modal-imgpick')?.open);
  };
  await openPick();
  const items = page.locator('.imgpick-item');
  await items.first().waitFor();
  await page.waitForFunction(() =>
    /Tippe auf/.test(document.getElementById('imgpick-body').innerText),
  );
  assert.equal(await items.count(), 1, 'aktuelles Bild und Flagge stehen nicht zur Wahl');
  await items.first().click();
  const [url, pick] = await get();
  assert.match(url, /Biei_Tree/);
  assert.equal(pick, 1);
  assert.match(await card.locator('img.act-img').getAttribute('src'), /Biei_Tree/);
  await page.reload();
  await page.waitForFunction(() => window.lazyLoaded === true);
  assert.deepEqual(await get(), [url, 1]);
  await go('view-activities', 'Aktivitäten');
  await page.evaluate(() => setFilter('Tokio'));
  await openPick();
  await page.locator('[data-img-act="none"]').click();
  assert.deepEqual(await get(), [null, 'none']);
  assert.equal(await card.locator('.act-img-placeholder').count(), 1);
  await page.locator('#toast button').click();
  assert.deepEqual(await get(), [url, 1]);
  assert.deepEqual(errors, []);
});

t('Startseite: zeigt den Weg zum nächsten Punkt, keine Uhrzeit', async () => {
  const seed = FIXTURE();
  seed.tp_start = day(-1);
  seed.tp_acts = JSON.stringify([
    { id: 1, topPlace: 'Tokio', type: '🏯 Sehenswürdigkeit', title: 'Senso-ji', desc: '', lat: 35.7148, lng: 139.7967, favorite: true, day: day(0), dayOrder: 0, time: '23:59' }, // prettier-ignore
  ]);
  await open(seed);
  const b = page.locator('#homeToday .lv-home');
  await b.waitFor();
  assert.match(await b.innerText(), /ca\. .+ (Weg|zu Fuß)/);
  assert.deepEqual(errors, []);
});

t(
  'Tagesplan: Punkte am Griff ziehen und mit Pfeiltasten verschieben, bleibt nach Neuladen',
  async () => {
    const seed = FIXTURE();
    seed.tp_plan = JSON.stringify(
      ['Eins', 'Zwei', 'Drei'].map((text, i) => ({ id: 601 + i, day: day(2), city: 'Tokio', text, dayOrder: i, done: false })), // prettier-ignore
    );
    await open(seed);
    await go('view-dayplan', 'Tagesplan');
    await pickDay(day(2));
    const titles = async () =>
      (await page.locator('#dayPlanList .dp-day .dayplan-item-title').allInnerTexts()).filter((x) =>
        /^(Eins|Zwei|Drei)$/.test(x),
      );
    const start = await titles();
    const grip = page.locator('#dayPlanList .dp-grip[data-id="603"]');
    const first = page.locator('#dayPlanList .dp-day .dayplan-item').first();
    await grip.scrollIntoViewIfNeeded();
    const g = await grip.boundingBox(),
      f = await first.boundingBox();
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await page.mouse.down();
    await page.mouse.move(g.x + g.width / 2, f.y + 6, { steps: 8 });
    await page.waitForFunction(() =>
      document
        .querySelector('#dayPlanList .dayplan-item')
        ?.querySelector('.dp-grip[data-id="603"]'),
    );
    // Ein Neuzeichnen im Hintergrund darf das Ziehen nicht abbrechen
    await page.evaluate(() => renderDayPlan());
    assert.equal(await page.locator('.dp-dragging').count(), 1);
    await page.mouse.up();
    const want = ['Drei', ...start.filter((x) => x !== 'Drei')];
    assert.deepEqual(await titles(), want);
    assert.equal(await page.locator('.dp-reopt').count(), 1);
    await grip.focus();
    await page.keyboard.press('ArrowDown');
    assert.deepEqual(await titles(), [want[1], 'Drei', want[2]]);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.id), '603');
    await page.reload();
    await go('view-dayplan', 'Tagesplan');
    await pickDay(day(2));
    assert.deepEqual(await titles(), [want[1], 'Drei', want[2]]);
    assert.deepEqual(errors, []);
  },
);

t(
  'Bewertungen: andere sehen, selbst mit halben Sternen bewerten, offline merken, entfernen',
  async () => {
    const sets = [];
    let down = false;
    await open(FIXTURE(), {
      beforeGoto: (p) =>
        p.route('**/api/ratings', (r) => {
          if (down) return r.fulfill({ status: 503, body: '{}' });
          const b = r.request().postDataJSON();
          if (b.set) sets.push(b.set);
          r.fulfill({
            contentType: 'application/json',
            body: JSON.stringify({ r: b.get.map(() => (sets.length ? [4.5, 3] : [4.25, 2])) }),
          });
        }),
    });
    await go('view-activities', 'Aktivitäten');
    const card = page.locator('.act-card .rt-card').first();
    await card.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => /\(?2 Bewertungen/.test(document.querySelector('.rt-card').innerText)); // prettier-ignore
    assert.match(await card.innerText(), /4,3/);
    await card.click();
    const sheet = page.locator('#modal-poi .rt-sheet');
    const star = async (x) => {
      const b = await sheet.locator('.rt-pick').boundingBox();
      await page.mouse.click(b.x + 44 * x, b.y + 24);
    };
    await sheet.locator('.rt-pick').waitFor();
    await page.waitForTimeout(400); // Sheet fährt ein
    await star(4.2);
    assert.equal(await sheet.locator('.rt-val').innerText(), '4,5 von 5 Sternen');
    await star(-0.3);
    assert.equal(await sheet.locator('.rt-val').innerText(), '0 von 5 Sternen');
    await star(3.8);
    await sheet.locator('[data-rt-act="save"]').click();
    await page.waitForFunction(() => /3 Bewertungen/.test(document.querySelector('#modal-poi .rt-sheet').innerText)); // prettier-ignore
    assert.equal(sets[0].stars, 4);
    assert.match(await sheet.innerText(), /Deine: 4,0/);
    // Kein Name im Klartext, die Kennung steht in keinem Export
    assert.ok(sets[0].keys.every((k) => /^[A-Za-z0-9_-]{22}$/.test(k)));
    assert.equal(await page.evaluate(() => EXPORT_KEYS.some((k) => /rat/.test(k))), false);
    // Server weg: gemerkt und später gesendet
    down = true;
    await sheet.locator('[data-rt-act="edit"]').click();
    await star(1.2);
    await sheet.locator('[data-rt-act="save"]').click();
    await page.waitForFunction(() => /"wait":true/.test(localStorage.getItem('tp_ratings')));
    assert.match(await sheet.innerText(), /Deine: 1,5/);
    await page.waitForFunction(() => /gemerkt/.test(document.body.innerText));
    down = false;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForFunction(() => !/"wait"/.test(localStorage.getItem('tp_ratings')));
    assert.equal(sets.at(-1).stars, 1.5);
    await sheet.locator('[data-rt-act="edit"]').click();
    await sheet.locator('[data-rt-act="del"]').click();
    await page.waitForFunction(() => localStorage.getItem('tp_ratings') === '{}');
    assert.equal(sets.at(-1).stars, null);
    assert.deepEqual(new Set(sets.map((x) => x.user)).size, 1);
  },
);

// ─── Standardkarte auf Englisch/Japanisch (features/basemap.js) ────────────
const OFM_STYLE = {
  version: 8,
  sources: {
    ne2_shaded: { type: 'raster', tiles: ['https://tiles.openfreemap.org/ne/{z}/{x}/{y}.png'] },
    openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
  },
  sprite: 'https://tiles.openfreemap.org/sprites/x/ofm',
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#eee' } },
    { id: 'shade', type: 'raster', source: 'ne2_shaded' },
    {
      id: 'city',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'] },
    },
    {
      id: 'shield',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'road',
      layout: { 'text-field': ['to-string', ['get', 'ref']], 'text-font': ['Noto Sans Regular'] },
    },
  ],
};
// Nachgestellter Dienst; tiles: false = Kacheln fallen aus. Zählt Abrufe je Art.
async function fakeOfm(p, { tiles = true } = {}) {
  const n = { style: 0, tile: 0, osm: 0, max: 0 };
  let busy = 0;
  const headers = { 'access-control-allow-origin': '*' };
  await p.route(/tile\.openstreetmap\.de/, (r) => (n.osm++, r.abort()));
  await p.route(/tiles\.openfreemap\.org/, async (r) => {
    const u = r.request().url();
    if (/styles\/liberty/.test(u)) return (n.style++, r.fulfill({ headers, json: OFM_STYLE }));
    if (/\/planet$/.test(u))
      return r.fulfill({
        headers,
        json: { tiles: ['https://tiles.openfreemap.org/planet/20260101_pt/{z}/{x}/{y}.pbf'] },
      });
    if (/\/planet\/2026/.test(u)) {
      n.tile++;
      if (!tiles) return r.abort();
      n.max = Math.max(n.max, ++busy);
      await new Promise((f) => setTimeout(f, 15));
      busy--;
    }
    if (/ofm(@2x)?\.json/.test(u)) return r.fulfill({ headers, json: {} });
    if (/ofm(@2x)?\.png/.test(u))
      return r.fulfill({
        headers,
        contentType: 'image/png',
        body: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          'base64',
        ),
      });
    return r.fulfill({ headers, contentType: 'application/octet-stream', body: '' });
  });
  return n;
}
const openMapIn = async (lang, opts) => {
  let n;
  const seed = FIXTURE();
  seed.tp_lang = lang;
  await open(seed, { beforeGoto: async (p) => (n = await fakeOfm(p, opts)) });
  await go('view-map', '');
  return n;
};
const glCanvas = () => page.locator('#map .maplibregl-canvas');

t('Karte: Deutsch bleibt bei openstreetmap.de und lädt MapLibre nicht', async () => {
  const n = await openMapIn('de');
  await page.waitForFunction(() => document.querySelector('#map .leaflet-tile-pane img'));
  assert.ok(n.osm > 0);
  assert.equal(n.style + n.tile, 0);
  assert.equal(await page.evaluate(() => typeof window.maplibregl), 'undefined');
  assert.deepEqual(errors, []);
});

t(
  'Karte: Englisch und Japanisch zeigen Ortsnamen der App-Sprache, Wechsel ohne Neustart',
  async () => {
    const n = await openMapIn('en');
    await glCanvas().waitFor({ state: 'attached' });
    await page.waitForFunction(() => map.getMaxZoom() === 19);
    assert.equal(n.osm, 0, 'keine deutsch beschrifteten Kartenbilder');
    assert.match(await page.locator('#map .leaflet-control-attribution').innerText(), /OpenFreeMap.*OpenMapTiles.*OpenStreetMap/); // prettier-ignore
    const label = () =>
      page.evaluate(() => {
        const gl = currentBaseLayer.getLayers()[0].getMaplibreMap();
        return [JSON.stringify(gl.getStyle().layers.find((l) => l.id === 'city').layout['text-field']), gl.getStyle().layers.map((l) => l.id)]; // prettier-ignore
      });
    await page.waitForFunction(() =>
      currentBaseLayer.getLayers()[0].getMaplibreMap().isStyleLoaded(),
    );
    const [en, ids] = await label();
    assert.match(en, /name:en/);
    assert.deepEqual(ids, ['bg', 'city', 'shield'], 'ohne Schummerung');
    await page.evaluate(() => setLanguage('ja'));
    await page.waitForFunction(() => currentBaseLayer.getLayers?.()[0]?.getMaplibreMap?.()?.isStyleLoaded()); // prettier-ignore
    assert.match((await label())[0], /name:ja/);
    assert.equal(await glCanvas().count(), 1);
    // Kartentyp wechseln und zurück, dann Deutsch: keine Reste
    await page.evaluate(() => (setMapType('satellite'), setMapType('standard')));
    await glCanvas().waitFor({ state: 'attached' });
    await page.evaluate(() => (setMapType('satellite'), setMapType('standard'), setLanguage('de')));
    await page.waitForFunction(() => document.querySelector('#map .leaflet-tile-pane img'));
    await page.waitForTimeout(300);
    assert.equal(await glCanvas().count(), 0);
    assert.deepEqual(errors, []);
  },
);

t('Karte: fällt OpenFreeMap aus, erscheint die bisherige Karte', async () => {
  // Kacheln fallen aus, Stil kommt
  let n = await openMapIn('en', { tiles: false });
  await page.waitForFunction(() => document.querySelector('#map .leaflet-tile-pane img'));
  for (let i = 0; i < 50 && !n.osm; i++) await page.waitForTimeout(50); // Bildabruf folgt dem Element
  assert.ok(n.tile >= 2 && n.osm > 0, JSON.stringify(n));
  assert.equal(await glCanvas().count(), 0);
  assert.deepEqual(errors, []);
  await ctx.close();
  // Dienst ganz weg (Netz im Test gesperrt)
  const seed = FIXTURE();
  seed.tp_lang = 'ja';
  await open(seed);
  await go('view-map', '');
  await page.waitForFunction(() => document.querySelector('#map .leaflet-tile-pane img'));
  assert.equal(await glCanvas().count(), 0);
  assert.equal(await page.evaluate(() => map.getMaxZoom()), 19);
  assert.deepEqual(errors, []);
});

t(
  'Karte: Offline-Check lädt auf Englisch Vektorkacheln, Stil und Schriften, höchstens 4 gleichzeitig',
  async () => {
    const n = await openMapIn('en');
    await glCanvas().waitFor({ state: 'attached' });
    await page.waitForTimeout(500);
    n.max = 0;
    await page.evaluate(() => offlineCheck.open());
    await page.waitForSelector('#offline-list [data-row="map"].is-miss');
    await page.evaluate(() => offlineCheck.fix());
    await page.waitForSelector('#offline-list [data-row="map"].is-ok');
    assert.ok(n.max <= 4, `gleichzeitig: ${n.max}`);
    const r = await page.evaluate(async () => {
      const keys = async (c) => (await (await caches.open(c)).keys()).map((k) => k.url);
      return { map: await keys('trip-planer-map'), vt: await keys('trip-planer-vtiles'), need: [...offlineCheck.neededTiles().keys()] }; // prettier-ignore
    });
    assert.deepEqual(
      r.need.filter((k) => !r.vt.includes(k)),
      [],
    );
    for (const x of ['styles/liberty', 'planet', 'Noto%20Sans%20Regular/0-255.pbf', 'maplibre-gl.js', 'maplibre-gl-worker.js'])
    assert.ok(r.map.some((u) => u.endsWith(x)), x); // prettier-ignore
    // Gespeicherte Kachel kommt unverändert und ohne Netz zurück
    const before = n.tile;
    await page.evaluate(
      () => (map.setView([35.6762, 139.6503], 16), map.setView([35.0116, 135.7681], 16)),
    );
    await page.waitForTimeout(500);
    assert.equal(n.tile, before);
    assert.deepEqual(errors, []);
  },
);

// ─── Aktivitäten: Stadt suchen (Lupe in der Ortsleiste) ───────────────────
const NIKKO = {
  name: 'Nikko',
  lat: '36.7199',
  lon: '139.6982',
  addresstype: 'city',
  display_name: 'Nikko, Tochigi, Japan',
  address: { country: 'Japan', country_code: 'jp' },
};
// Ortssuche und Quellen nachstellen; hits = Antwort der Ortssuche
async function openCitySearchTest(hits, seed = FIXTURE()) {
  await open(seed);
  await stubCity(hits);
  await go('view-activities', 'Aktivitäten');
}
const stubCity = (hits) =>
  page.evaluate((list) => {
    window.__near = [];
    nominatimFetch = async (u) => ({
      ok: true,
      json: async () => (/search\?/.test(u) ? list : {}),
    });
    wikiCatQuery = async (l, lat, lng, cat) => {
      window.__near.push(+lat.toFixed(1));
      return l === 'en' && cat.t === '🏯 Sehenswürdigkeit' && Math.abs(lat - 36.72) < 0.1
        ? [
            { title: 'Toshogu Shrine', lat: 36.7581, lng: 139.5989 },
            { title: 'Shinkyo Bridge', lat: 36.7533, lng: 139.6041 },
          ]
        : [];
    };
    fetchPOIDetails = async (p, city) => ({ desc: `${p.title} in ${city}`, imgUrl: null });
    sightNotable = async (p) => (p.notable = true);
  }, hits);
const actsText = () => page.locator('#activitiesList').innerText();
async function searchFor(q) {
  await page.locator('#activityFilters .chip-search').click();
  await page.fill('#city-input', q);
  await page.press('#city-input', 'Enter');
}

t(
  'Stadt suchen: Lupe ganz links, zeigt Aktivitäten der Stadt, ohne die Reise zu ändern',
  async () => {
    await openCitySearchTest([NIKKO]);
    const first = page.locator('#activityFilters > *').first();
    assert.equal(await first.getAttribute('aria-label'), 'Stadt suchen');
    await searchFor('Nikko');
    await page.waitForFunction(() => !document.querySelector('#modal-city[open]'));
    assert.match(await page.locator('#activityFilters .chip.active').first().innerText(), /^Nikko/);
    await page.waitForFunction(() => /Shinkyo/.test(document.getElementById('activitiesList').innerText)); // prettier-ignore
    assert.match(await actsText(), /Toshogu/);
    assert.match(await actsText(), /km vom Zentrum/);
    // Reise und das, was gesichert und abgeglichen wird, bleiben unberührt
    const r = await page.evaluate(() => (persist(), { places: places.length, acts: localStorage.tp_acts, own: JSON.parse(localStorage.tp_acts_city), exported: EXPORT_KEYS.includes('tp_acts_city') })); // prettier-ignore
    assert.equal(r.places, 3);
    assert.doesNotMatch(r.acts, /Toshogu/);
    assert.equal(r.own.acts.length, 2);
    assert.equal(r.exported, false);
    // Neustart: Stadt, Treffer und Auswahl sind noch da
    await page.reload();
    await page.waitForFunction(() => window.lazyLoaded === true);
    await go('view-activities', 'Aktivitäten');
    assert.match(await page.locator('#activityFilters .chip.active').first().innerText(), /^Nikko/);
    assert.match(await actsText(), /Toshogu/);
    // × entfernt sie samt Treffern
    assert.equal(
      await page.evaluate(() => document.getElementById('activityFilters').scrollLeft),
      0,
    ); // Lupe bleibt sichtbar
    await page.locator('#activityFilters .chip-x').click();
    assert.equal(await page.locator('#activityFilters [data-city="Nikko"]').count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem('tp_acts_city')), null);
    assert.ok(await page.evaluate(() => !acts.some((a) => /Toshogu/.test(a.title)) && acts.length >= 3)); // prettier-ignore
    assert.deepEqual(errors, []);
  },
);

t(
  'Stadt suchen: Einplanen geht an jedem Reisetag und gehört zur Station dieses Tages',
  async () => {
    await openCitySearchTest([NIKKO]);
    await searchFor('Nikko');
    await page.waitForFunction(() => /Toshogu/.test(document.getElementById('activitiesList').innerText)); // prettier-ignore
    const id = await page.evaluate(() => acts.find((a) => a.title === 'Toshogu Shrine').id);
    await page.evaluate((x) => openActDayPicker(x), id);
    const days = page.locator('#actday-days [data-day]');
    assert.equal(await days.count(), await page.evaluate(() => tripDays().length));
    assert.match(await days.first().innerText(), /· Tokio/);
    await days.nth(1).click();
    await page.locator('#actday-save').click();
    const get = () => page.evaluate((x) => { const a = acts.find((y) => y.id === x); return { city: a.topPlace, day: a.day, saved: /Toshogu/.test(localStorage.tp_acts) }; }, id); // prettier-ignore
    assert.deepEqual(await get(), { city: 'Tokio', day: day(3), saved: true });
    // Bleibt in der Liste der gesuchten Stadt sichtbar und steht im Tagesplan
    assert.match(await actsText(), /Toshogu/);
    assert.ok(await page.evaluate((d) => dayEntries(d).some((e) => e.ref?.title === 'Toshogu Shrine'), day(3))); // prettier-ignore
    // Verschieben auf einen Tag in Osaka, dann wieder ausplanen
    await page.evaluate((x) => openActDayPicker(x), id);
    await days.last().click();
    await page.locator('#actday-save').click();
    assert.equal((await get()).city, 'Osaka');
    await page.evaluate((x) => unplanAct(x), id);
    assert.deepEqual(await get(), { city: 'Nikko', day: '', saved: false });
    assert.deepEqual(errors, []);
  },
);

t(
  'Stadt suchen: mehrere Orte zur Auswahl, Station springt direkt, Fehler werden gesagt',
  async () => {
    const place = (name, state, lat, country) => ({ ...NIKKO, name, lat: String(lat), display_name: `${name}, ${state}, ${country}`, address: { country } }); // prettier-ignore
    await openCitySearchTest([
      place('Fuchu', 'Tokio', 35.67, 'Japan'),
      place('Fuchu', 'Hiroshima', 34.39, 'Japan'),
      { ...place('Japan', '', 36, 'Japan'), addresstype: 'country' },
    ]);
    await searchFor('Fuchu');
    const items = page.locator('#city-results .search-item');
    await items.first().waitFor();
    assert.deepEqual(await items.allInnerTexts(), [
      'Fuchu, Tokio, Japan',
      'Fuchu, Hiroshima, Japan',
    ]);
    await items.nth(1).click();
    assert.equal(await page.evaluate(() => searchCity.lat), 34.39);
    // Eigene Station: ohne Suche dorthin
    await searchFor('kyoto');
    assert.match(await page.locator('#activityFilters .chip.active').first().innerText(), /^Kyoto/);
    // Kurzname einer Großstadt: Weiler gleichen Namens zählen nicht, die Stadt steckt in der Adresse des Bahnhofs
    const kanazawa = await page.evaluate(
      () =>
    cityHits([
      { name: '金沢', lat: '36.578', lon: '136.647', addresstype: 'railway', importance: 0.5, display_name: '金沢, 金沢市', address: { city: '金沢市', province: '石川県', country: 'Japan' } }, // prettier-ignore
      { name: '金沢', lat: '35.49', lon: '134.12', addresstype: 'quarter', importance: 0.13, display_name: '金沢, 鳥取市', address: { country: 'Japan' } }, // prettier-ignore
    ], '金沢').map((h) => h.label), // prettier-ignore
    );
    assert.deepEqual(kanazawa, ['金沢市, 石川県, Japan']);
    // Nichts gefunden, dann ohne Netz
    await stubCity([]);
    await searchFor('Xyzstadt');
    await page.waitForFunction(() => /Keinen Ort namens „Xyzstadt“/.test(document.getElementById('city-results').innerText)); // prettier-ignore
    await ctx.setOffline(true);
    await page.press('#city-input', 'Enter');
    assert.match(await page.locator('#city-results').innerText(), /Kein Netz/);
    assert.deepEqual(errors, []);
  },
);

t('Aktivitäten: spät antwortende Quelle bringt nahe Orte nach, aber nicht Hunderte', async () => {
  await open();
  await go('view-activities', 'Aktivitäten');
  const n = await page.evaluate(async () => {
    acts = [];
    const p = places[0],
      cat = CATS.find((c) => c.t === '🍣 Restaurant');
    fetchPOIDetails = async (x) => ({ desc: x.title, imgUrl: null });
    fetchRating = async () => null;
    wikiCatQuery = async (l) =>
      l === 'en' ? [{ title: 'Fernes Lokal', lat: p.hotelLat + 0.08, lng: p.hotelLng }] : [];
    let answer;
    osmRestoQuery = () => new Promise((r) => (answer = r)); // antwortet erst nach der Auswahl
    const real = window.setTimeout;
    window.setTimeout = (f, ms, ...a) => real(f, ms >= 3000 ? 50 : ms, ...a); // Wartezeit abkürzen
    await loadCategory('Tokio', cat, true, 5);
    const first = acts.length;
    answer(
      Array.from({ length: 120 }, (_, i) => ({
        title: `Nahes Lokal ${String.fromCharCode(65 + (i % 26))}${i}`,
        lat: p.hotelLat + 0.0003 * (i + 1),
        lng: p.hotelLng,
      })),
    );
    await new Promise((r) => real(r, 1500));
    window.setTimeout = real;
    return [first, acts.length];
  });
  assert.equal(n[0], 1);
  assert.ok(n[1] > 1 && n[1] <= 6, `Einträge: ${n[1]}`);
  assert.deepEqual(errors, []);
});
