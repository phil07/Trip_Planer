// GET /api/proxy?u=<URL> – leitet ausgewählte öffentliche Abfragen über den eigenen Worker:
// Wikipedia/Wikivoyage/Wikidata/Commons (api.php), OpenStreetMap-Suche (Nominatim) und Google-Übersetzung (gtx).
// Vorteile: Die Dienste sehen nicht die IP und den Standort des Handys, sondern die des Workers; gleiche
// Abfragen kommen aus dem Cloudflare-Cache (auch für andere Geräte); Nominatim bekommt die verlangte Kennung.
// Nur die eigene App darf fragen, nur GET, nur die Adressen unten – kein offener Proxy.
import { NATIVE_ORIGIN } from './translate.js';
import { rateLimited } from './places.js';

const DAY = 86400;
// [Muster der vollständigen Adresse, Cache-Dauer in Sekunden]
export const PROXY_RULES = [
  [/^https:\/\/[a-z]{2,3}(-[a-z]{2,4})?\.(wikipedia|wikivoyage)\.org\/w\/api\.php\?/, DAY],
  [/^https:\/\/(www\.wikidata|commons\.wikimedia)\.org\/w\/api\.php\?/, DAY],
  [/^https:\/\/nominatim\.openstreetmap\.org\/(search|reverse)\?/, 7 * DAY],
  [/^https:\/\/translate\.googleapis\.com\/translate_a\/single\?/, 30 * DAY],
];
export function proxyRule(u) {
  if (typeof u !== 'string' || u.length > 2000) return null;
  let parsed;
  try {
    parsed = new URL(u);
  } catch (e) {
    return null;
  }
  // Keine Zugangsdaten, kein anderer Port, keine Tricks mit @ oder \
  if (parsed.username || parsed.password || parsed.port || /[@\\\s]/.test(u)) return null;
  const r = PROXY_RULES.find(([re]) => re.test(u));
  return r ? { url: parsed.href, ttl: r[1] } : null;
}

const cors = (request) =>
  request.headers.get('Origin') === NATIVE_ORIGIN
    ? {
        'access-control-allow-origin': NATIVE_ORIGIN,
        'access-control-allow-methods': 'GET, OPTIONS',
        vary: 'Origin',
      }
    : {};
const reply = (request, body, status, extra = {}) =>
  new Response(body, {
    status,
    headers: Object.assign(
      { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      cors(request),
      extra,
    ),
  });

export async function handleProxy(request, env, url) {
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: cors(request) });
  if (request.method !== 'GET') return reply(request, '{"error":"method"}', 405);
  const origin = request.headers.get('Origin');
  const sameSite = request.headers.get('Sec-Fetch-Site') === 'same-origin';
  if (origin ? origin !== url.origin && origin !== NATIVE_ORIGIN : !sameSite)
    return reply(request, '{"error":"forbidden"}', 403);
  const rule = proxyRule(url.searchParams.get('u'));
  if (!rule) return reply(request, '{"error":"not allowed"}', 400);
  // Großzügiger als bei den Orte-Diensten: das Laden einer Station fragt Wikipedia/Wikidata oft
  if (
    rateLimited('proxy:' + (request.headers.get('CF-Connecting-IP') || 'unknown'), Date.now(), 1500)
  )
    return reply(request, '{"error":"rate"}', 429);

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(`${url.origin}/__proxy/${encodeURIComponent(rule.url)}`);
  const hit = cache && (await cache.match(cacheKey));
  if (hit)
    return reply(request, hit.body, 200, {
      'content-type': hit.headers.get('content-type') || 'application/json',
      'x-proxy-cache': 'hit',
    });

  let res;
  try {
    res = await fetch(rule.url, {
      headers: {
        'user-agent': 'TripPlaner/1.0 (+' + url.origin + '/datenschutz)',
        accept: 'application/json, text/plain;q=0.8',
        'accept-language': 'de,en;q=0.8',
      },
      signal: AbortSignal.timeout(10000),
    });
  } catch (e) {
    return reply(request, '{"error":"upstream unreachable"}', 502);
  }
  const type = res.headers.get('content-type') || 'application/json';
  if (!/json|javascript|text\/plain/.test(type)) return reply(request, '{"error":"type"}', 502);
  const text = await res.text();
  if (!res.ok)
    return reply(
      request,
      text.slice(0, 2000),
      res.status === 429 ? 429 : res.status >= 500 ? 502 : res.status,
      { 'content-type': type },
    );
  // Wikimedia meldet Überlastung mit Status 200 und {"error":…}: nicht einen Tag lang merken
  if (cache && !/^\s*\{"error"/.test(text))
    await cache
      .put(
        cacheKey,
        new Response(text, {
          headers: { 'content-type': type, 'cache-control': `public, max-age=${rule.ttl}` },
        }),
      )
      .catch(() => {});
  return reply(request, text, 200, { 'content-type': type });
}
