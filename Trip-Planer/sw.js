// Trip Planer PWA – Service Worker (Build v212: bei jedem Release mitziehen, sonst erkennt der Browser kein SW-Update)
importScripts('version.js'); // sets self.APP_VERSION – single source of truth
importScripts('features/reminders-sw.js'); // Erinnerungen vor Stationswechseln (Periodic Sync)
const CACHE = 'trip-planer-' + self.APP_VERSION;
const PRECACHE = [
  './',
  './index.html',
  './style.css',
  './core/logging.js',
  './core/errors.js',
  './core/export-keys.js',
  './core/config.js',
  './core/secrets.js',
  './core/lazy.js',
  './core/countries.js',
  './core/backnav.js',
  './core/drafts.js',
  './core/subimage.js',
  './core/i18n.js',
  './i18n/de.json',
  './i18n/en.json',
  './i18n/dicts.js',
  './i18n/en.js',
  './i18n/ja.js',
  './app.js',
  './sync.js',
  './version.js',
  './handlers.js',
  './boot.js',
  './pwa.js',
  './theme.js',
  './manifest.json',
  './icons/icon-192.svg',
  './icons/icon-512.svg',
  './icons/icon-192-v2.png',
  './icons/icon-512-v2.png',
  './icons/icon-192-maskable-v2.png',
  './icons/icon-512-maskable-v2.png',
  './vendor/leaflet/leaflet.js',
  './vendor/leaflet/leaflet.css',
  './vendor/leaflet/images/layers.png',
  './vendor/leaflet/images/layers-2x.png',
  './vendor/leaflet/images/marker-icon.png',
  './vendor/leaflet/images/marker-icon-2x.png',
  './vendor/leaflet/images/marker-shadow.png',
  './vendor/phosphor/style.css',
  './vendor/phosphor/Phosphor.woff2',
  './features/calendar.js',
  './features/calendar.css',
  './features/taxicard.js',
  './features/taxicard.css',
  './features/share.js',
  './features/share.css',
  './vendor/qrcode-generator/qrcode.js',
  './features/wxicons.js',
  './features/weather.js',
  './features/weather.css',
  './features/transit.js',
  './features/connections.js',
  './features/leave.js',
  './features/daycheck.js',
  './features/ratings.js',
  './features/transit.css',
  './features/emergency.js',
  './features/emergency.css',
  './features/splitcosts.js',
  './features/splitcosts.css',
  './features/openinghours.js',
  './features/openinghours.css',
  './features/documents.js',
  './features/vault.js',
  './features/extract-prompt.js',
  './features/bookingread.js',
  './features/documents.css',
  './features/journalplus.js',
  './features/imagepick.js',
  './features/journalplus.css',
  './features/reminders.js',
  './features/reminders.css',
  './features/reminders-sw.js',
  './features/packcategories.css',
  './features/todos.js',
  './features/todos.css',
  './features/poisheet.js',
  './features/poisheet.css',
  './features/offline.js',
  './features/offline.css',
  './features/quake.js',
  './features/quake.css',
  './features/taxfree.js',
  './features/taxfree.css',
  './redesign.css',
  './features/basemap.js',
  './features/actsources.js',
  './features/placesdata.js',
  './datenschutz',
  './nutzungsbedingungen',
  './impressum',
  './privacy',
  './terms',
  './legal-notice',
  './privacy-ja',
  './terms-ja',
  './legal-notice-ja',
  './manifest.en.json',
  './manifest.ja.json',
];
const TILE_CACHE = 'trip-planer-tiles';
// Karte auf Englisch/Japanisch (features/basemap.js): MapLibre, Stil und Schriften bzw. Vektorkacheln
const MAP_CACHE = 'trip-planer-map',
  VT_CACHE = 'trip-planer-vtiles';
// App-Sprache für Benachrichtigungen; core/i18n.js legt sie hier ab (localStorage gibt es im Service Worker nicht)
const LANG_CACHE = 'trip-planer-lang';
const SW_TEXT = {
  de: {
    title: 'Trip Planer – Update verfügbar',
    body: 'Version {v} ist verfügbar. Tippe zum Aktualisieren.',
    now: 'Jetzt aktualisieren',
    later: 'Später',
    msg: 'Neue Nachricht',
    rem: 'Trip Planer – Erinnerung',
  },
  en: {
    title: 'Trip Planer – update available',
    body: 'Version {v} is available. Tap to update.',
    now: 'Update now',
    later: 'Later',
    msg: 'New message',
    rem: 'Trip Planer – reminder',
  },
  ja: {
    title: 'Trip Planer – アップデートがあります',
    body: 'バージョン{v}を利用できます。タップして更新してください。',
    now: '今すぐ更新',
    later: '後で',
    msg: '新しいメッセージ',
    rem: 'Trip Planer – リマインダー',
  },
};
async function swText() {
  try {
    const r = await (await caches.open(LANG_CACHE)).match('./__lang');
    return SW_TEXT[r ? await r.text() : 'de'] || SW_TEXT.de;
  } catch (e) {
    return SW_TEXT.de;
  }
}

// ─── GETEILTE DATEI (Web Share Target) ────────────────────────────────────────
// Die Datei bleibt nur im Arbeitsspeicher, bis die Seite sie abholt (höchstens 2 Minuten) – sie wird nie
// unverschlüsselt auf dem Gerät abgelegt. Verschlüsselt gespeichert wird sie erst beim Sichern in „Dokumente“.
const SHARE_KEEP_MS = 120000;
let sharedItem = null; // { file, count, title, text, url }
let sharedDone = null;
function keepShared(item) {
  sharedDone?.();
  sharedItem = item;
  return new Promise((resolve) => {
    const timer = setTimeout(() => sharedDone?.(), SHARE_KEEP_MS);
    sharedDone = () => {
      clearTimeout(timer);
      sharedItem = sharedDone = null;
      resolve();
    };
  });
}
async function receiveShare(e) {
  let query = 'share-target=error';
  try {
    const form = await e.request.formData();
    const str = (k) => (typeof form.get(k) === 'string' ? form.get(k).slice(0, 100000) : '');
    const files = form.getAll('files').filter((f) => typeof f === 'object' && f.size > 0);
    const item = {
      file: files[0] || null,
      count: files.length,
      title: str('title'),
      text: str('text'),
      url: str('url'),
    };
    if (item.file || item.text || item.url) {
      // Hält den Service Worker wach, bis die Seite die Datei übernommen hat
      e.waitUntil(keepShared(item));
      query = 'share-target=item';
    }
  } catch (err) {
    console.warn('Teilen:', err?.name);
  }
  return Response.redirect(new URL('./?' + query, self.registration.scope).href, 303);
}
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'share-take' || !e.ports?.[0]) return;
  e.ports[0].postMessage(sharedItem);
  sharedDone?.();
});
const TILE_CACHE_MAX = 2000; // ~40 KB je Kachel → höchstens rund 80 MB
let tilePuts = 0;
// Dieselbe Kachel kommt über a./b./c.-Subdomains: ein gemeinsamer Schlüssel, sonst liegt sie dreifach im Cache
const tileKey = (url) => url.replace(/\/\/[abc]\.tile\./, '//tile.');
// Fremd-Hosts, deren Dateien (versioniert, CSS/Fonts) offline aus dem Cache kommen dürfen.
const CDN_HOSTS = [
  'cdn.jsdelivr.net',
  'cdnjs.cloudflare.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
];

// ─── INSTALL ──────────────────────────────────────────────────────────────────
// Vorladen Datei für Datei (6 gleichzeitig). Jede fertige Datei meldet den Stand an die offenen
// Seiten, damit dort ein Fortschrittsbalken mit verbleibender Zeit laufen kann.
async function notifyClients(msg) {
  const list = await self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .catch(() => []);
  list.forEach((c) => c.postMessage(msg));
}
async function precacheWithProgress(cache) {
  const requests = PRECACHE.map((u) => new Request(u, { cache: 'reload' }));
  const total = requests.length,
    started = Date.now();
  let done = 0,
    failed = 0,
    next = 0;
  notifyClients({ type: 'precache-progress', done: 0, total, startedAt: started });
  async function worker() {
    while (next < requests.length) {
      const req = requests[next++];
      try {
        await cache.add(req);
      } catch (err) {
        failed++;
        console.warn('SW precache:', req.url, err);
      }
      done++;
      notifyClients({ type: 'precache-progress', done, total, failed, startedAt: started });
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  notifyClients({ type: 'precache-done', done, total, failed });
  if (failed)
    console.warn('SW precache: ' + failed + ' Datei(en) fehlen, Installation läuft weiter');
}
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => precacheWithProgress(c))
      .catch((err) => console.warn('SW precache failed (install continues):', err)),
  );
  // Kein auto-skipWaiting hier: die offene Seite übernimmt das Update selbst (SKIP_WAITING), sobald
  // niemand gerade etwas eingibt. Ohne offene Seite gilt die neue Version beim nächsten Start.
});

// ─── MESSAGE ──────────────────────────────────────────────────────────────────
self.addEventListener('message', (e) => {
  if (e.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

// ─── ACTIVATE ─────────────────────────────────────────────────────────────────
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => ![CACHE, TILE_CACHE, LANG_CACHE, MAP_CACHE, VT_CACHE].includes(k))
            .map((k) => caches.delete(k)),
        ),
      ),
  );
  self.clients.claim();
});

// ─── PERIODIC BACKGROUND SYNC ─────────────────────────────────────────────────
// Wird von Chrome auf Android ausgelöst, wenn die App im Hintergrund ist und
// WLAN/Strom vorhanden. Voraussetzung: periodicSync.register() im Client +
// Notification-Berechtigung für Push-Benachrichtigungen.
self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'check-update') {
    e.waitUntil(checkForUpdates());
  }
});

async function checkForUpdates() {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (clients.some((c) => c.visibilityState === 'visible')) return; // App sichtbar → dort erscheint der Update-Hinweis
  try {
    // Versionsdatei vom Server holen (ungecacht)
    const res = await fetch('./version.js?nocache=' + Date.now(), { cache: 'no-store' });
    const text = await res.text();
    const m = text.match(/APP_VERSION\s*=\s*['"]([^'"]+)['"]/);
    if (!m) return;
    const serverVersion = m[1];
    if (serverVersion !== self.APP_VERSION) {
      // Neue Version verfügbar → Push-Benachrichtigung anzeigen
      const tx = await swText();
      await self.registration.showNotification(tx.title, {
        body: tx.body.replace('{v}', serverVersion),
        icon: './icons/icon-192-v2.png',
        badge: './icons/icon-192-v2.png',
        tag: 'app-update',
        renotify: false,
        data: { url: './?action=update', version: serverVersion },
        actions: [
          { action: 'update', title: tx.now },
          { action: 'dismiss', title: tx.later },
        ],
      });
    }
  } catch (e) {
    // TypeError = normaler Fetch-Fehler (offline) – kein Log-Rauschen.
    if (!(e instanceof TypeError)) console.warn('SW update check failed:', e);
  }
}

// ─── PUSH (FCM / Web Push) ────────────────────────────────────────────────────
// Empfängt Push-Nachrichten vom Backend (z. B. Cloudflare Worker + FCM).
// Nur Ziele innerhalb der App zulassen – eine Push-Nachricht darf keine fremde Seite öffnen.
function safeAppUrl(u) {
  try {
    const url = new URL(typeof u === 'string' ? u : './', self.registration.scope);
    return url.href.startsWith(self.registration.scope) ? url.href : self.registration.scope;
  } catch (e) {
    return self.registration.scope;
  }
}
const pushText = (v, d, max) => (typeof v === 'string' && v.trim() ? v.slice(0, max) : d);
self.addEventListener('push', (e) => {
  let raw = {};
  try {
    raw = e.data?.json() || {};
  } catch (err) {
    console.error('SW push parse error:', err);
  }
  if (!raw || typeof raw !== 'object') raw = {};
  const data = {
    title: pushText(raw.title, 'Trip Planer', 80),
    body: pushText(raw.body, '', 240),
    tag: pushText(raw.tag, 'push', 40),
    url: safeAppUrl(raw.url),
  };
  e.waitUntil(
    (async () =>
      self.registration.showNotification(data.title, {
        body: data.body || (await swText()).msg,
        icon: './icons/icon-192-v2.png',
        badge: './icons/icon-192-v2.png',
        tag: data.tag,
        data: { url: data.url },
      }))(),
  );
});

// ─── NOTIFICATION CLICK ───────────────────────────────────────────────────────
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = safeAppUrl(e.notification.data?.url);
  if (e.action === 'dismiss') return;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const match = clients.find((c) => c.url.startsWith(self.registration.scope));
      if (match)
        return match
          .navigate(url)
          .catch(() => null)
          .then((c) => (c || match).focus());
      return self.clients.openWindow(url);
    }),
  );
});

// ─── BACKGROUND SYNC ──────────────────────────────────────────────────────────
// 1. Periodic Sync: Alle 12 Stunden (min. 720 Minuten, Chrome-Enforcement)
//    → Prüft im Hintergrund auf neue Versionen.
// 2. Online-Trigger: Sofortiger Check beim Schalten ins Online-Zustand
//    → Nutzer hat wieder Internet → prüft sofort nach Updates.

// Online-Trigger: Sofortiger Update-Check beim Schalten ins Online-Zustand
// (Browser sendet 'online'-Event an alle Clients, wir nutzen Background Sync)
self.addEventListener('sync', (e) => {
  if (e.tag === 'check-online') {
    e.waitUntil(checkForUpdates());
  }
});

// ─── FETCH ────────────────────────────────────────────────────────────────────
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);

  // Network-only: Live-APIs
  const isApi =
    url.hostname.includes('wikipedia.org') ||
    url.hostname.includes('wikimedia.org') ||
    url.hostname.includes('wikidata.org') ||
    url.hostname.includes('wikivoyage.org') ||
    url.hostname.includes('graph.mapillary.com') ||
    url.hostname.includes('api.content.tripadvisor.com') ||
    url.hostname.includes('nominatim.openstreetmap.org') ||
    url.hostname.includes('router.project-osrm.org') ||
    url.hostname.includes('routing.openstreetmap.de') ||
    url.hostname.includes('opentripmap.com') ||
    url.hostname.includes('overpass-api.de') ||
    url.hostname.includes('overpass.kumi.systems') ||
    url.hostname.includes('overpass.openstreetmap.ru') ||
    url.hostname.includes('translate.googleapis.com') ||
    url.hostname.includes('text.pollinations.ai') ||
    url.hostname.includes('maps.googleapis.com') ||
    url.hostname.includes('api.yelp.com') ||
    url.hostname.includes('hereapi.com') ||
    url.hostname.includes('api.mapbox.com') ||
    url.hostname.includes('api.geoapify.com') ||
    url.hostname.includes('api.frankfurter.dev') ||
    url.hostname.includes('api.open-meteo.com'); // Wetter: eigener localStorage-Cache in features/weather.js
  if (isApi) {
    e.respondWith(fetch(e.request).catch(() => new Response('', { status: 503 })));
    return;
  }

  // Network-only: eigene API des Workers (Kurzlinks) – nie cachen
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) return;

  // Network-only: Satellit/Topo (Kachel-Volumen/Lizenz)
  if (url.hostname.includes('arcgisonline.com') || url.hostname.includes('opentopomap.org')) {
    e.respondWith(fetch(e.request).catch(() => new Response('', { status: 503 })));
    return;
  }

  // Cache-first + network fallback: OSM-Kartenkacheln (eigener, versionsunabhängiger Cache)
  if (
    url.hostname.includes('wikimedia.org') ||
    url.hostname.includes('openstreetmap.org') ||
    url.hostname.includes('openstreetmap.de')
  ) {
    e.respondWith(
      caches.open(TILE_CACHE).then((tc) =>
        tc.match(tileKey(e.request.url)).then((cached) => {
          if (cached) return cached;
          return fetch(e.request)
            .then((resp) => {
              if (resp.ok && !resp.redirected) {
                const copy = resp.clone();
                // Aufräumen nur jede 50. neue Kachel: die Schlüsselliste zu lesen ist bei 2000 Einträgen teuer
                e.waitUntil(
                  tc
                    .put(tileKey(e.request.url), copy)
                    .then(() => ++tilePuts % 50 === 0 && trimCache(tc, TILE_CACHE_MAX)),
                );
              }
              return resp;
            })
            .catch(() => new Response('', { status: 503 }));
        }),
      ),
    );
    return;
  }

  // Kacheln und Stil speichert die App selbst (features/basemap.js)
  if (url.hostname === 'tiles.openfreemap.org') return;
  // MapLibre: groß und nur für Englisch/Japanisch nötig – beim ersten Gebrauch laden, bleibt über Updates hinweg
  // (die Version steht im Pfad)
  if (url.origin === self.location.origin && url.pathname.includes('/vendor/maplibre-')) {
    e.respondWith(
      caches.open(MAP_CACHE).then(async (c) => {
        const hit = await c.match(e.request.url);
        if (hit) return hit;
        const resp = await fetch(e.request);
        if (resp.ok && !resp.redirected) e.waitUntil(c.put(e.request.url, resp.clone()));
        return resp;
      }),
    );
    return;
  }

  // Cache-first nur für die eigenen App-Dateien und bekannte, feste CDN-Quellen.
  // Alles andere (fremde Skripte, unbekannte Hosts, Nicht-GET) geht ungecacht ans
  // Netz – eine einmal manipulierte Antwort kann sich so nicht im Cache festsetzen.
  // Bilder (z. B. Aktivitätsfotos) bleiben offline verfügbar; sie führen keinen Code aus.
  // Geteilte Mail (Web Share Target): immer die App-Seite, auch offline – die Parameter liest die Seite selbst
  if (
    e.request.mode === 'navigate' &&
    url.origin === self.location.origin &&
    url.searchParams.has('share-target')
  ) {
    if (e.request.method === 'POST') {
      e.respondWith(receiveShare(e));
      return;
    }
    e.respondWith(caches.match('./index.html').then((r) => r || fetch('./index.html')));
    return;
  }
  const cacheable =
    e.request.method === 'GET' &&
    (url.origin === self.location.origin ||
      CDN_HOSTS.includes(url.hostname) ||
      e.request.destination === 'image');
  if (!cacheable) return;
  e.respondWith(
    caches.match(e.request).then((cached) => {
      if (cached) return cached;
      return fetch(e.request)
        .then((resp) => {
          if (resp.ok && !resp.redirected) {
            const copy = resp.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copy));
          }
          return resp;
        })
        .catch(() =>
          e.request.mode === 'navigate'
            ? caches.match('./index.html').then((r) => r || Response.error())
            : Response.error(),
        );
    }),
  );
});

async function trimCache(cache, max) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}
