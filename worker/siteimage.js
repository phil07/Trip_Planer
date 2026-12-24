// GET /api/siteimage?osm=N123 – Vorschaubild (og:image) der offiziellen Website eines Ziels.
// Enge Grenzen, damit daraus kein offener Abruf-Dienst wird:
//   • Die App schickt keine Adresse, nur die Kennung eines OpenStreetMap-Eintrags. Die Website liest der Worker
//     selbst aus diesem Eintrag.
//   • Nur https, nur öffentliche Namen (keine IP-Adressen, keine internen Endungen), kein anderer Port, keine
//     Zugangsdaten. Jede Weiterleitung wird neu geprüft, höchstens drei.
//   • Höchstens 256 KB HTML, 8 Sekunden, ohne Cookies. Zurück geht nie Seiteninhalt, nur Adresse, Art und Größe
//     des Bildes. Das Bild selbst lädt danach das Handy.
import { NATIVE_ORIGIN } from './translate.js';
import { rateLimited } from './places.js';

const DAY = 86400;
const MAX_HTML = 256 * 1024;
const MAX_REDIRECTS = 3;
const PRIVATE_TLD =
  /\.(local|localhost|internal|intranet|lan|home|corp|arpa|test|example|invalid|onion)$/;
// Soziale Netze und Portale: ihr Vorschaubild ist nicht das der Website des Ziels
const NOT_OFFICIAL =
  /(^|\.)(facebook|instagram|twitter|x|tiktok|youtube|google|goo|line|wikipedia|wikimedia|tripadvisor|booking|agoda|tabelog|gnavi|hotpepper|yelp|linktr|bit)\.[a-z]{2,3}(\.[a-z]{2})?$/;

// Prüft eine Adresse und hebt http auf https an. Liefert ein URL-Objekt oder null.
export function safeUrl(u, base) {
  let p;
  try {
    p = new URL(u, base);
  } catch (e) {
    return null;
  }
  if (p.href.length > 1500 || p.username || p.password || p.port) return null;
  if (p.protocol === 'http:') p.protocol = 'https:';
  if (p.protocol !== 'https:') return null;
  // Letzter Teil beginnt mit einem Buchstaben: schließt IPv4 aus; „:“ und „[“ (IPv6) passen ohnehin nicht
  if (!/^([a-z0-9_-]+\.)+[a-z][a-z0-9-]+$/.test(p.hostname) || PRIVATE_TLD.test(p.hostname))
    return null;
  return p;
}

const entities = (s) =>
  s
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, '&');
// Adresse des Vorschaubilds aus den Meta-Angaben; og:image vor twitter:image
export function previewImage(html) {
  const found = {};
  for (const [tag] of html.matchAll(/<meta\s[^>]{1,2000}>/gi)) {
    const attr = (n) => {
      const m = tag.match(new RegExp(`\\s${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i'));
      return m ? (m[1] ?? m[2] ?? m[3]) : '';
    };
    const key = (attr('property') || attr('name')).toLowerCase();
    if (/^(og:image(:secure_url|:url)?|twitter:image(:src)?)$/.test(key) && !found[key])
      found[key] = entities(attr('content')).trim();
  }
  return (
    found['og:image:secure_url'] ||
    found['og:image'] ||
    found['og:image:url'] ||
    found['twitter:image'] ||
    found['twitter:image:src'] ||
    ''
  );
}

// Abruf mit eigener Prüfung jeder Weiterleitung
async function guarded(start, init, signal) {
  let u = start;
  for (let i = 0; u && i <= MAX_REDIRECTS; i++) {
    const res = await fetch(u.href, { ...init, redirect: 'manual', signal });
    if (res.status < 300 || res.status > 399) return { res, url: u };
    await res.body?.cancel().catch(() => {});
    u = safeUrl(res.headers.get('location') || '', u.href);
    if (u && NOT_OFFICIAL.test(u.hostname)) return null;
  }
  return null;
}
// Liest höchstens MAX_HTML und nur bis zum Ende des Kopfbereichs
async function readHead(res) {
  if (!res.body) return '';
  const reader = res.body.getReader(),
    dec = new TextDecoder();
  let html = '',
    size = 0;
  while (size < MAX_HTML) {
    const { done, value } = await reader.read();
    if (done) return html;
    size += value.byteLength;
    html += dec.decode(value.subarray(0, MAX_HTML), { stream: true });
    if (/<\/head>/i.test(html.slice(-value.byteLength - 10))) break;
  }
  await reader.cancel().catch(() => {});
  return html;
}

async function websiteOf(osm, agent) {
  const res = await fetch(
    `https://nominatim.openstreetmap.org/lookup?format=json&extratags=1&osm_ids=${osm}`,
    { headers: { 'user-agent': agent }, signal: AbortSignal.timeout(8000) },
  );
  if (!res.ok) throw new Error('lookup');
  const t = (await res.json())?.[0]?.extratags || {};
  const site = String(t.website || t['contact:website'] || t.url || '').split(';')[0].trim(); // prettier-ignore
  return /^https?:\/\//i.test(site) ? site : site ? 'https://' + site : '';
}
const NONE = { image: '' };
async function lookUp(site, agent) {
  const start = safeUrl(site);
  if (!start || NOT_OFFICIAL.test(start.hostname)) return NONE;
  const signal = AbortSignal.timeout(8000);
  const headers = { 'user-agent': agent, accept: 'text/html', 'accept-language': 'ja,en;q=0.8,de;q=0.6' }; // prettier-ignore
  const page = await guarded(start, { headers }, signal);
  if (!page) return NONE;
  if (!page.res.ok || !/^text\/html|xhtml/i.test(page.res.headers.get('content-type') || '')) {
    await page.res.body?.cancel().catch(() => {});
    return NONE;
  }
  const found = previewImage(await readHead(page.res));
  const img = found && safeUrl(found, page.url.href);
  if (!img) return NONE;
  // Nur Art und Größe: daran erkennt die App Logos (wenig Daten je Bildpunkt)
  const head = await guarded(
    img,
    { method: 'HEAD', headers: { 'user-agent': agent, accept: 'image/*' } },
    signal,
  );
  const type = (head?.res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!head?.res.ok || !/^image\/(jpe?g|png|webp|avif)$/.test(type)) return NONE;
  return {
    image: head.url.href,
    site: page.url.hostname.replace(/^www\./, ''),
    type,
    bytes: Number(head.res.headers.get('content-length')) || 0,
  };
}

const cors = (request) =>
  request.headers.get('Origin') === NATIVE_ORIGIN
    ? {
        'access-control-allow-origin': NATIVE_ORIGIN,
        'access-control-allow-methods': 'GET, OPTIONS',
        vary: 'Origin',
      }
    : {};
const reply = (request, obj, status = 200) =>
  new Response(typeof obj === 'string' ? obj : JSON.stringify(obj), {
    status,
    headers: Object.assign(
      { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      cors(request),
    ),
  });

export async function handleSiteImage(request, env, url) {
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: cors(request) });
  if (request.method !== 'GET') return reply(request, { error: 'method' }, 405);
  const origin = request.headers.get('Origin');
  const sameSite = request.headers.get('Sec-Fetch-Site') === 'same-origin';
  if (origin ? origin !== url.origin && origin !== NATIVE_ORIGIN : !sameSite)
    return reply(request, { error: 'forbidden' }, 403);
  const osm = url.searchParams.get('osm') || '';
  if (!/^[NWR][1-9]\d{0,14}$/.test(osm)) return reply(request, { error: 'invalid' }, 400);
  if (rateLimited('site:' + (request.headers.get('CF-Connecting-IP') || 'unknown'), Date.now(), 120))
    return reply(request, { error: 'rate' }, 429); // prettier-ignore

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(`${url.origin}/__siteimage/${osm}`);
  const hit = cache && (await cache.match(cacheKey));
  if (hit) return reply(request, await hit.text());

  const agent = 'TripPlaner/1.0 (+' + url.origin + '/datenschutz)';
  let site;
  try {
    site = await websiteOf(osm, agent);
  } catch (e) {
    return reply(request, { error: 'upstream' }, 502);
  }
  let out = NONE,
    ttl = 7 * DAY;
  try {
    if (site) out = await lookUp(site, agent);
  } catch (e) {
    ttl = DAY; // Website nicht erreichbar: morgen wieder versuchen
  }
  const text = JSON.stringify(out);
  if (cache)
    await cache
      .put(
        cacheKey,
        new Response(text, {
          headers: {
            'content-type': 'application/json',
            'cache-control': `public, max-age=${ttl}`,
          },
        }),
      )
      .catch(() => {});
  return reply(request, text);
}
