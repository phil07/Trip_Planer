// Orte, Bewertungen und Fotos über den Worker: die App fragt hier, der Worker hängt den Schlüssel aus
// einem Worker-Secret an. So steht kein Schlüssel im App-Code, und auch Dienste, die nur Server-Aufrufe
// erlauben (Yelp, Tripadvisor, Google REST), funktionieren. Nur für Google und Mapbox kann der Nutzer in der App
// einen eigenen Schlüssel eintragen; dann fragt die App diese beiden direkt (gleiche Abfragen wie hier).
//
// GET /api/places?p=<Abfrage>&…   Nur fest definierte Abfragen mit geprüften Parametern – kein offener Proxy.
// GET /api/places?p=status        Welche Dienste eingerichtet sind: {"google":true,"otm":false,…}
//
// Secrets (Cloudflare → Worker → Einstellungen → Variablen und Secrets, oder `npx wrangler secret put NAME`):
//   GOOGLE_PLACES_KEY, MAPBOX_TOKEN, OTM_KEY, GEOAPIFY_KEY, YELP_KEY, TRIPADVISOR_KEY, MAPILLARY_TOKEN
import { NATIVE_ORIGIN } from './translate.js';

export const PROVIDER_SECRETS = {
  google: 'GOOGLE_PLACES_KEY',
  mapbox: 'MAPBOX_TOKEN',
  otm: 'OTM_KEY',
  geoapify: 'GEOAPIFY_KEY',
  yelp: 'YELP_KEY',
  ta: 'TRIPADVISOR_KEY',
  mapillary: 'MAPILLARY_TOKEN',
};
const DAY = 86400;

const num = (v, min, max) => {
  const n = Number(v);
  return v !== null && v !== '' && Number.isFinite(n) && n >= min && n <= max ? n : null;
};
const str = (v, re, max) => (typeof v === 'string' && v.length <= max && re.test(v) ? v : null);
const lat = (q) => num(q.get('lat'), -90, 90),
  lng = (q) => num(q.get('lng'), -180, 180);

export const GOOGLE_SEARCH_MASK =
  'places.id,places.displayName,places.location,places.formattedAddress,places.types,places.primaryType,places.rating,places.userRatingCount,places.photos.name';
export function googleSearchBody(p) {
  const b = p.box ? p.box.split(',').map(Number) : null;
  return {
    textQuery: p.q,
    maxResultCount: 20,
    languageCode: p.lang || 'de',
    ...(p.region ? { regionCode: p.region } : {}),
    ...(b
      ? {
          locationBias: {
            rectangle: {
              low: { latitude: b[0], longitude: b[1] },
              high: { latitude: b[2], longitude: b[3] },
            },
          },
        }
      : {}),
  };
}

// Pro Abfrage: Dienst, geprüfte Parameter, Aufruf beim Anbieter und wie lange das Ergebnis gilt.
// App-Sprache; ältere App-Fassungen schicken keine (dann Deutsch)
const uiLang = (q) => (/^(de|en|ja)$/.test(q.get('lang') || '') ? q.get('lang') : 'de');
const OPS = {
  'otm.radius': {
    provider: 'otm',
    ttl: DAY,
    params: (q) => ({
      lat: lat(q),
      lng: lng(q),
      radius: num(q.get('radius'), 100, 20000),
      limit: num(q.get('limit'), 1, 150),
    }),
    req: (p, k) => ({
      url: `https://api.opentripmap.com/0.1/en/places/radius?radius=${p.radius}&lon=${p.lng}&lat=${p.lat}&limit=${p.limit}&rate=2&format=json&apikey=${encodeURIComponent(k)}`,
    }),
  },
  'otm.xid': {
    provider: 'otm',
    ttl: 7 * DAY,
    params: (q) => ({ xid: str(q.get('xid'), /^[A-Za-z0-9]+$/, 40) }),
    req: (p, k) => ({
      url: `https://api.opentripmap.com/0.1/en/places/xid/${p.xid}?apikey=${encodeURIComponent(k)}`,
    }),
  },
  geoapify: {
    provider: 'geoapify',
    ttl: DAY,
    params: (q) => ({
      categories: str(q.get('categories'), /^[a-z0-9_.,]+$/, 300),
      lat: lat(q),
      lng: lng(q),
      radius: num(q.get('radius'), 100, 20000),
      limit: num(q.get('limit'), 1, 50),
    }),
    req: (p, k) => ({
      url: `https://api.geoapify.com/v2/places?categories=${encodeURIComponent(p.categories)}&filter=circle:${p.lng},${p.lat},${p.radius}&bias=proximity:${p.lng},${p.lat}&limit=${p.limit}&apiKey=${encodeURIComponent(k)}`,
    }),
  },
  yelp: {
    provider: 'yelp',
    ttl: DAY,
    params: (q) => ({
      categories: str(q.get('categories'), /^[a-z0-9_,]+$/, 200),
      lat: lat(q),
      lng: lng(q),
      radius: num(q.get('radius'), 100, 40000),
    }),
    req: (p, k) => ({
      url: `https://api.yelp.com/v3/businesses/search?latitude=${p.lat}&longitude=${p.lng}&radius=${Math.round(p.radius)}&categories=${encodeURIComponent(p.categories)}&sort_by=distance&limit=50`,
      headers: { Authorization: `Bearer ${k}` },
    }),
  },
  mapbox: {
    provider: 'mapbox',
    ttl: DAY,
    params: (q) => ({
      category: str(q.get('category'), /^[a-z_]+$/, 60),
      lat: lat(q),
      lng: lng(q),
    }),
    req: (p, k) => ({
      url: `https://api.mapbox.com/search/searchbox/v1/category/${p.category}?proximity=${p.lng},${p.lat}&limit=25&access_token=${encodeURIComponent(k)}`,
    }),
  },
  mapillary: {
    provider: 'mapillary',
    ttl: 7 * DAY,
    params: (q) => ({ lat: lat(q), lng: lng(q) }),
    req: (p, k) => {
      const d = 0.0004;
      return {
        url: `https://graph.mapillary.com/images?access_token=${encodeURIComponent(k)}&fields=id,thumb_1024_url,computed_geometry&bbox=${p.lng - d},${p.lat - d},${p.lng + d},${p.lat + d}&limit=10`,
      };
    },
  },
  'ta.search': {
    provider: 'ta',
    ttl: 7 * DAY,
    params: (q) => ({
      q: str(q.get('q'), /^[^<>]{1,120}$/u, 120),
      lat: lat(q),
      lng: lng(q),
      category: q.get('category') ? str(q.get('category'), /^(restaurants|attractions)$/, 20) : '',
    }),
    req: (p, k, origin) => ({
      url: `https://api.content.tripadvisor.com/api/v1/location/search?key=${encodeURIComponent(k)}&searchQuery=${encodeURIComponent(p.q)}&latLong=${p.lat},${p.lng}${p.category ? `&category=${p.category}` : ''}&language=de`,
      headers: { accept: 'application/json', referer: origin + '/' },
    }),
  },
  'ta.details': {
    provider: 'ta',
    ttl: 7 * DAY,
    params: (q) => ({ id: str(q.get('id'), /^\d{1,12}$/, 12), lang: uiLang(q) }),
    req: (p, k, origin) => ({
      url: `https://api.content.tripadvisor.com/api/v1/location/${p.id}/details?key=${encodeURIComponent(k)}&language=${p.lang}&currency=EUR`,
      headers: { accept: 'application/json', referer: origin + '/' },
    }),
  },
  'google.nearby': {
    provider: 'google',
    ttl: DAY,
    params: (q) => ({
      lat: lat(q),
      lng: lng(q),
      radius: num(q.get('radius'), 100, 50000),
      lang: uiLang(q),
    }),
    req: (p, k) => ({
      url: 'https://places.googleapis.com/v1/places:searchNearby',
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Goog-Api-Key': k,
        'X-Goog-FieldMask':
          'places.displayName,places.location,places.rating,places.userRatingCount,places.formattedAddress,places.photos.name,places.types',
      },
      body: JSON.stringify({
        includedPrimaryTypes: ['restaurant'],
        maxResultCount: 20,
        rankPreference: 'DISTANCE',
        languageCode: p.lang,
        locationRestriction: {
          circle: { center: { latitude: p.lat, longitude: p.lng }, radius: p.radius },
        },
      }),
    }),
  },
  'google.text': {
    provider: 'google',
    ttl: 7 * DAY,
    params: (q) => ({
      q: str(q.get('q'), /^[^<>]{1,160}$/u, 160),
      lat: lat(q),
      lng: lng(q),
      want: str(q.get('want'), /^(rating|photo|summary)$/, 10),
    }),
    req: (p, k) => ({
      url: 'https://places.googleapis.com/v1/places:searchText',
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Goog-Api-Key': k,
        'X-Goog-FieldMask': {
          rating: 'places.rating,places.userRatingCount,places.location,places.googleMapsUri',
          photo: 'places.photos.name',
          summary: 'places.editorialSummary,places.location',
        }[p.want],
      },
      body: JSON.stringify({
        textQuery: p.q,
        maxResultCount: 1,
        languageCode: 'de',
        locationBias: { circle: { center: { latitude: p.lat, longitude: p.lng }, radius: 2000 } },
      }),
    }),
  },
  // Allgemeine Suche nach Namen (Aktivitäten durchsuchen): bis zu 8 Treffer, bevorzugt im Rechteck um die Stationen.
  'google.search': {
    provider: 'google',
    ttl: 7 * DAY,
    params: (q) => {
      const box = q.get('box')
        ? str(q.get('box'), /^-?\d{1,3}(\.\d+)?(,-?\d{1,3}(\.\d+)?){3}$/, 80)
        : '';
      const nums = box ? box.split(',').map(Number) : [];
      const okBox =
        !box ||
        (nums[0] >= -90 &&
          nums[2] <= 90 &&
          nums[0] <= nums[2] &&
          nums[1] >= -180 &&
          nums[3] <= 180 &&
          nums[1] <= nums[3]);
      return {
        q: str(q.get('q'), /^[^<>]{2,120}$/u, 120),
        lang: q.get('lang') ? str(q.get('lang'), /^[a-z]{2}$/, 2) : 'de',
        region: q.get('region') ? str(q.get('region'), /^[A-Z]{2}$/, 2) : '',
        box: okBox ? box : null,
      };
    },
    req: (p, k) => ({
      url: 'https://places.googleapis.com/v1/places:searchText',
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Goog-Api-Key': k,
        'X-Goog-FieldMask': GOOGLE_SEARCH_MASK,
      },
      body: JSON.stringify(googleSearchBody(p)),
    }),
  },
  'google.photo': {
    provider: 'google',
    ttl: 7 * DAY,
    params: (q) => ({
      name: str(q.get('name'), /^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/, 600),
    }),
    req: (p, k) => ({
      url: `https://places.googleapis.com/v1/${p.name}/media?maxWidthPx=700&skipHttpRedirect=true&key=${encodeURIComponent(k)}`,
    }),
  },
};

// Grobe Bremse pro IP (je Worker-Instanz): schützt das Kontingent vor Dauerschleifen und Skripten.
const RATE_MAX = 240,
  RATE_WINDOW_MS = 10 * 60 * 1000;
const hits = new Map();
export function rateLimited(ip, now = Date.now(), max = RATE_MAX) {
  const h = hits.get(ip);
  if (!h || now > h.reset) {
    hits.set(ip, { n: 1, reset: now + RATE_WINDOW_MS });
    if (hits.size > 5000) hits.clear();
    return false;
  }
  return ++h.n > max;
}

const cors = (request) =>
  request.headers.get('Origin') === NATIVE_ORIGIN
    ? {
        'access-control-allow-origin': NATIVE_ORIGIN,
        'access-control-allow-methods': 'GET, OPTIONS',
        vary: 'Origin',
      }
    : {};
const reply = (request, body, status = 200, extra = {}) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: Object.assign(
      { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      cors(request),
      extra,
    ),
  });

export async function handlePlaces(request, env, url) {
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: cors(request) });
  if (request.method !== 'GET') return reply(request, { error: 'method' }, 405);
  // Nur die eigene Web-App (gleiche Herkunft) und die Android-App. Gleiche Herkunft schickt bei GET
  // oft kein Origin, aber Sec-Fetch-Site.
  const origin = request.headers.get('Origin');
  const sameSite = request.headers.get('Sec-Fetch-Site') === 'same-origin';
  if (origin ? origin !== url.origin && origin !== NATIVE_ORIGIN : !sameSite)
    return reply(request, { error: 'forbidden' }, 403);

  const opName = url.searchParams.get('p') || '';
  if (opName === 'status') {
    return reply(
      request,
      Object.fromEntries(Object.entries(PROVIDER_SECRETS).map(([p, s]) => [p, !!env[s]])),
      200,
      { 'cache-control': 'private, max-age=600' },
    );
  }
  const op = OPS[opName];
  if (!op) return reply(request, { error: 'unknown' }, 400);
  const key = env[PROVIDER_SECRETS[op.provider]];
  if (!key) return reply(request, { error: 'not configured', provider: op.provider }, 501);
  const p = op.params(url.searchParams);
  if (Object.values(p).some((v) => v === null)) return reply(request, { error: 'invalid' }, 400);
  if (rateLimited(request.headers.get('CF-Connecting-IP') || 'unknown'))
    return reply(request, { error: 'rate' }, 429);

  // Gleiche Abfrage → gleiches Ergebnis: zwischenspeichern spart Kontingent (Schlüssel gehört nicht in den Cache-Key).
  const cacheKey = new Request(
    `${url.origin}/__places/${opName}?${new URLSearchParams(Object.entries(p).map(([k, v]) => [k, String(v)])).toString()}`,
  );
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const hit = cache && (await cache.match(cacheKey));
  if (hit) return reply(request, await hit.text());

  const r = op.req(p, key, url.origin);
  let res;
  try {
    res = await fetch(r.url, {
      method: r.method || 'GET',
      headers: r.headers || {},
      body: r.body,
      signal: AbortSignal.timeout(10000),
    });
  } catch (e) {
    return reply(request, { error: 'upstream unreachable' }, 502);
  }
  if (!res.ok)
    return reply(
      request,
      { error: 'upstream', status: res.status },
      res.status === 429 ? 429 : 502,
    );
  const text = await res.text();
  if (cache)
    await cache
      .put(
        cacheKey,
        new Response(text, {
          headers: {
            'content-type': 'application/json',
            'cache-control': `public, max-age=${op.ttl}`,
          },
        }),
      )
      .catch(() => {});
  return reply(request, text);
}
