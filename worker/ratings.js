// Bewertungen der Reisenden (0 bis 5 Sterne in halben Schritten), gemeinsam für alle Nutzer.
// Datenbank: SQLite in einem Durable Object (Binding RATINGS, siehe wrangler.jsonc) – Cloudflare legt sie beim
// ersten Deploy selbst an. Gespeichert werden je Ort nur Prüfsummen (Name + grobe Lage, in der App berechnet),
// die Sterne, der Zeitpunkt und die Prüfsumme einer zufälligen Geräte-Kennung: kein Name, kein Konto, keine IP.
//
// POST /api/ratings  { get?: [[key, …], …], set?: { user, keys, stars: 0–5 | null } }
//   → { r: [[Schnitt, Anzahl] | null, …] }   (stars: null löscht die eigene Bewertung)
import { NATIVE_ORIGIN, corsFor, json } from './translate.js';

const KEY_RE = /^[A-Za-z0-9_-]{22}$/;
const MAX_BODY = 24 * 1024,
  MAX_PLACES = 25,
  MAX_KEYS = 16; // Orte haben mehrere Namen (deutsch, vor Ort) und liegen an Zellgrenzen
const WINDOW_MS = 10 * 60000,
  MAX_WRITES = 40, // Bewertungen je Anschluss und Zeitfenster
  MAX_READS = 600;

const keyList = (v) =>
  Array.isArray(v) && v.length > 0 && v.length <= MAX_KEYS && v.every((k) => KEY_RE.test(k));
export const validStars = (s) =>
  s === null || (typeof s === 'number' && s >= 0 && s <= 5 && Number.isInteger(s * 2));

export function parseBody(raw) {
  if (raw.length > MAX_BODY) return null;
  let b;
  try {
    b = JSON.parse(raw);
  } catch {
    return null;
  }
  const get = b?.get ?? [];
  if (!Array.isArray(get) || get.length > MAX_PLACES || !get.every((k) => keyList(k))) return null;
  if (b?.set === undefined) return get.length ? { get } : null;
  const { user, keys, stars } = b.set || {};
  if (typeof user !== 'string' || !KEY_RE.test(user)) return null;
  if (!keyList(keys) || !validStars(stars)) return null;
  return { get, set: { user, keys, stars } };
}

async function sha(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(buf).slice(0, 16)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export async function handleRatings(request, env, url) {
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: corsFor(request) });
  if (request.method !== 'POST') return json({ error: 'method' }, 405, request);
  const origin = request.headers.get('Origin');
  if (origin !== url.origin && origin !== NATIVE_ORIGIN)
    return json({ error: 'forbidden' }, 403, request);
  if (!env.RATINGS) return json({ error: 'RATINGS-Binding fehlt – siehe wrangler.jsonc' }, 501, request); // prettier-ignore
  const body = parseBody(await request.text());
  if (!body) return json({ error: 'Ungültige Daten' }, 400, request);
  // In der Datenbank steht nur die Prüfsumme der Kennung: Mit ihr allein kann niemand fremde Bewertungen ändern.
  if (body.set) body.set.user = await sha('rater|' + body.set.user);
  // Der Anschluss dient nur der Mengenbegrenzung im Arbeitsspeicher und wird nie gespeichert.
  body.ip = request.headers.get('CF-Connecting-IP') || '';
  const res = await env.RATINGS.get(env.RATINGS.idFromName('all')).fetch('https://ratings/', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return json(await res.json(), res.status, request);
}

export class Ratings {
  constructor(state) {
    this.sql = state.storage.sql;
    this.hits = new Map();
    this.since = 0;
    // Ein Ort hat je Name eine Zeile pro Person; beim Zählen gilt je Person nur die neueste.
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS ratings (
        k TEXT NOT NULL, user TEXT NOT NULL, stars REAL NOT NULL, t INTEGER NOT NULL,
        PRIMARY KEY (k, user)
      ) WITHOUT ROWID`,
    );
  }
  allowed(ip, kind, max) {
    const now = Date.now();
    if (now - this.since > WINDOW_MS) {
      this.hits.clear();
      this.since = now;
    }
    const id = kind + ip,
      n = (this.hits.get(id) || 0) + 1;
    this.hits.set(id, n);
    return n <= max;
  }
  stats(keys) {
    const marks = keys.map(() => '?').join(',');
    // SQLite liefert bei MAX(t) die Sterne genau dieser neuesten Zeile
    const [row] = this.sql
      .exec(
        `SELECT COUNT(*) AS n, AVG(stars) AS avg FROM
          (SELECT stars, MAX(t) FROM ratings WHERE k IN (${marks}) GROUP BY user)`,
        ...keys,
      )
      .toArray();
    return row?.n ? [Math.round(row.avg * 100) / 100, row.n] : null;
  }
  save({ user, keys, stars }) {
    const t = Date.now();
    for (const k of new Set(keys))
      this.sql.exec('DELETE FROM ratings WHERE k = ? AND user = ?', k, user);
    if (stars === null) return;
    for (const k of new Set(keys))
      this.sql.exec(
        'INSERT INTO ratings (k, user, stars, t) VALUES (?, ?, ?, ?)',
        k,
        user,
        stars,
        t,
      );
  }
  async fetch(request) {
    const { get, set, ip } = await request.json();
    if (!this.allowed(ip, set ? 'w' : 'r', set ? MAX_WRITES : MAX_READS))
      return Response.json({ error: 'Zu viele Anfragen' }, { status: 429 });
    if (set) this.save(set);
    return Response.json({ r: get.map((keys) => this.stats(keys)) });
  }
}
