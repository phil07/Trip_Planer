// ─── BEWERTUNGEN DER REISENDEN ─────────────────────────────────────────────
// Jede Aktivität lässt sich mit 0 bis 5 Sternen (halbe Schritte) bewerten, egal ob sie zu dieser Reise gehört
// oder man früher dort war. Alle Nutzer sehen Schnitt und Anzahl. Die Datenbank liegt beim eigenen
// Cloudflare-Worker (worker/ratings.js, /api/ratings).
// Damit derselbe Ort bei allen zusammenfindet, obwohl jede Reise eigene IDs hat, wird er über Name (deutsch,
// Original, vor Ort) und Lage bzw. die Wikidata-Nummer erkannt – verschickt werden davon nur Prüfsummen.
(function () {
  'use strict';
  const API =
    (window.Capacitor?.isNativePlatform?.() ? 'https://japan.iphilipp07-869.workers.dev' : '') +
    '/api/ratings';
  const OWN = 'tp_ratings'; // eigene Bewertungen: { Prüfsumme: { s, t, keys, wait? } } – je Gerät, nicht je Reise
  const RATER = 'tp_rater'; // zufällige Geräte-Kennung; steht bewusst in keinem Export und keinem Teilen-Link
  const FRESH = 10 * 60000,
    RETRY = 2 * 60000,
    BATCH = 25;

  // ── Welcher Ort ist das? ──
  const norm = (s) =>
    String(s || '')
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '');
  const num = (x) => typeof x === 'number' && Number.isFinite(x);
  // Klartext der Schlüssel: `own` = unter diesen wird gespeichert, `all` = unter diesen wird gesucht
  function plainKeys(p) {
    const names = [...new Set([p.title, p.orig, p.titleDe].map(norm).filter(Boolean))];
    const wd = /^Q\d+$/.test(p.wikidata || '') ? [`w|${p.wikidata}`] : [];
    if (!num(p.lat) || !num(p.lng)) {
      const k = [...wd, ...names.map((n) => `c|${norm(p.city)}|${n}`)];
      return { own: k, all: k };
    }
    // Zellen von gut 1 km; Restaurants enger, sonst fielen Filialen einer Kette zusammen
    const size = p.type === '🍣 Restaurant' ? 0.002 : 0.01;
    const at = (n, y, x) => `g|${size}|${y}|${x}|${n}`;
    const y = p.lat / size,
      x = p.lng / size;
    const own = [...wd, ...names.map((n) => at(n, Math.floor(y), Math.floor(x)))];
    // Quellen setzen den Punkt leicht verschieden: die nächstgelegenen Nachbarzellen mitsuchen
    const near = (v) => [Math.round(v) - 1, Math.round(v)];
    const all = [...wd];
    for (const n of names) for (const a of near(y)) for (const b of near(x)) all.push(at(n, a, b));
    return { own, all };
  }
  const b64 = (bytes) =>
    btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  const hash = async (s) =>
    b64(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))).slice(
        0,
        16,
      ),
    );

  const known = new Map(); // Klartext → { id, plain, keys?, stat, at, bad }
  const byId = new Map();
  const place = (a) => ({
    title: a.title,
    orig: a.orig,
    titleDe: a.titleDe,
    wikidata: a.wikidata,
    lat: a.lat,
    lng: a.lng,
    type: a.type,
    city: a.topPlace ?? a.city,
  });
  function entry(a) {
    const plain = plainKeys(place(a));
    const sig = plain.all.join('\n');
    if (!sig) return null;
    let e = known.get(sig);
    if (!e) {
      e = { id: String(known.size + 1), plain, stat: undefined, at: 0, bad: 0 };
      known.set(sig, e);
      byId.set(e.id, e);
    }
    return e;
  }
  async function keysOf(e) {
    e.keys ??= {
      own: await Promise.all(e.plain.own.map(hash)),
      all: await Promise.all(e.plain.all.map(hash)),
    };
    return e.keys;
  }

  // ── Eigene Bewertungen auf diesem Gerät ──
  const loadOwn = () => readJsonKey(OWN, isObj, {});
  function mine(e) {
    if (!e.keys) return null;
    const own = loadOwn();
    const hit = Object.values(own)
      .filter((x) => Array.isArray(x?.keys) && x.keys.some((k) => e.keys.all.includes(k)))
      .sort((x, y) => y.t - x.t)[0];
    return hit || null;
  }
  function rater() {
    let id = localStorage.getItem(RATER);
    if (!/^[A-Za-z0-9_-]{22}$/.test(id || '')) {
      id = b64(crypto.getRandomValues(new Uint8Array(16)));
      safeSetItem(RATER, id);
    }
    return id;
  }

  // ── Netz ──
  async function post(body) {
    const r = await fetchWithTimeout(API, 12000, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (!Array.isArray(j?.r)) throw new Error('Unerwartete Antwort');
    return j.r.map((x) =>
      Array.isArray(x) && num(x[0]) && x[1] > 0 ? { avg: x[0], n: x[1] } : null,
    );
  }
  let queue = new Set(),
    timer = 0;
  const stale = (e) => Date.now() - e.at > FRESH && Date.now() - e.bad > RETRY;
  function want(e) {
    if (!e.keys) keysOf(e).then(() => paint(e)); // eigene Sterne sind auch ohne Netz bekannt
    if (!stale(e) || navigator.onLine === false) return;
    queue.add(e);
    timer ||= setTimeout(flush, 200);
  }
  async function flush() {
    timer = 0;
    const list = [...queue].filter(stale).slice(0, BATCH);
    list.forEach((e) => queue.delete(e));
    if (!list.length) return;
    list.forEach((e) => (e.bad = Date.now())); // nicht doppelt fragen, solange die Antwort aussteht
    try {
      const keys = await Promise.all(list.map(keysOf));
      const r = await post({ get: keys.map((k) => k.all) });
      list.forEach((e, i) => {
        e.stat = r[i] ?? null;
        e.at = Date.now();
        paint(e);
      });
    } catch (err) {
      softErr(err, 'Bewertungen');
      queue.clear();
      return;
    }
    if (queue.size) timer ||= setTimeout(flush, 50);
  }

  // stars: 0–5 oder null (löschen). Ohne Netz bleibt sie auf dem Gerät und geht später raus.
  async function save(e, stars) {
    const keys = await keysOf(e),
      own = loadOwn(),
      before = mine(e);
    const old = [...new Set(before?.keys || [])].slice(0, 16);
    Object.keys(own).forEach((k) => {
      if (own[k]?.keys?.some((x) => keys.all.includes(x))) delete own[k];
    });
    own[keys.own[0]] = { s: stars, t: Date.now(), keys: [...new Set([...keys.own, ...old])].slice(0, 16), wait: true }; // prettier-ignore
    if (!writeJson(OWN, own)) return false;
    paint(e);
    return send(keys.own[0], e);
  }
  async function send(id, e) {
    const x = loadOwn()[id];
    if (!x?.wait) return true;
    try {
      const [stat] = await post({
        set: { user: rater(), keys: x.keys, stars: x.s },
        get: [e ? e.keys.all : x.keys],
      });
      const own = loadOwn(); // inzwischen neu bewertet? Dann nicht überschreiben
      if (own[id]?.t === x.t) {
        if (x.s === null) delete own[id];
        else delete own[id].wait;
        writeJson(OWN, own);
      }
      if (e) {
        e.stat = stat;
        e.at = Date.now();
        paint(e);
      }
      return true;
    } catch (err) {
      softErr(err, 'Bewertung senden');
      return false;
    }
  }
  async function sendWaiting() {
    if (navigator.onLine === false) return;
    for (const [id, x] of Object.entries(loadOwn())) if (x?.wait && !(await send(id))) return;
  }

  // ── Anzeige ──
  const fmt = (v, d = 1) =>
    Number(v).toLocaleString(uiLocale(), { minimumFractionDigits: d, maximumFractionDigits: d });
  const starText = (v) => _t('ratings.vonFuenf', { v: fmt(v, v % 1 ? 1 : 0) });
  const count = (n) => _t(n === 1 ? 'ratings.eine' : 'ratings.anzahl', { n: n.toLocaleString(uiLocale()) }); // prettier-ignore
  const ownStars = (e) => {
    const m = mine(e);
    return m && num(m.s) ? m.s : null;
  };
  let edit = null; // { id, v } – offene Eingabe im Ort-Sheet
  const bar = (v) => {
    const five = '<span>★</span>'.repeat(5);
    return `<span class="rt-big" aria-hidden="true"><span class="rt-off">${five}</span><span class="rt-on" style="width:${v * 20}%">${five}</span></span>`;
  };
  function inner(e, mode) {
    const s = e.stat,
      own = ownStars(e);
    if (mode === 'row')
      return s
        ? `<span role="img" aria-label="${esc(starText(s.avg))}">★ ${fmt(s.avg)}</span> (${s.n})`
        : '';
    const line = s
      ? `${starsHtml(s.avg)} <b>${fmt(s.avg)}</b> <span class="rt-n">${esc(count(s.n))}</span>`
      : `${starsHtml(0)} <span class="rt-n">${esc(_t(s === null ? 'ratings.keine' : mode === 'sheet' ? 'ratings.kurz' : 'ratings.titel'))}</span>`;
    const label = own === null ? _t('ratings.bewerten') : _t('ratings.deine', { v: fmt(own) });
    if (mode === 'card') return `<span>${line}</span><span class="rt-do">${esc(label)}</span>`;
    if (edit?.id !== e.id)
      return `<div class="rt-line"><span>${line}</span><button type="button" class="rt-do" data-rt-act="edit">${ico('star', '★')}<span>${esc(label)}</span></button></div>`;
    return `<div class="rt-edit" role="group" aria-label="${esc(_t('ratings.deineBewertung'))}">
      <div class="rt-pick">${bar(edit.v)}<input type="range" min="0" max="5" step="0.5" value="${edit.v}" aria-label="${esc(_t('ratings.deineBewertung'))}" aria-valuetext="${esc(starText(edit.v))}"></div>
      <output class="rt-val">${esc(starText(edit.v))}</output>
      <p class="rt-hint">${esc(_t('ratings.hinweis'))}</p>
      <div class="rt-btns"><button type="button" class="btn" data-rt-act="save">${esc(_t('ratings.speichern'))}</button>
      ${own === null ? '' : `<button type="button" class="btn btn-secondary" data-rt-act="del">${esc(_t('ratings.entfernen'))}</button>`}
      <button type="button" class="btn btn-secondary" data-rt-act="cancel">${esc(_t('ratings.abbrechen'))}</button></div></div>`;
  }
  // mode: 'card' (Aktivitätskarte, öffnet das Sheet) · 'row' (Tagesplan) · 'sheet' (mit Eingabe)
  function html(a, mode) {
    const e = entry(a);
    if (!e) return '';
    const at = `data-rt="${e.id}" data-rt-mode="${mode}"`;
    if (mode === 'card')
      return `<button type="button" class="rt rt-card" ${at} data-id="${esc(String(a.id))}">${inner(e, mode)}</button>`;
    if (mode === 'row') return `<span class="rt" ${at}>${inner(e, mode)}</span>`;
    return `<div class="rt rt-sheet" ${at}>${inner(e, mode)}</div>`;
  }
  function paintEl(el, e) {
    const mode = el.dataset.rtMode;
    // Während der Eingabe nicht unter dem Finger neu zeichnen
    if (mode === 'sheet' && edit?.id === e.id && el.querySelector('.rt-edit')) return;
    const h = inner(e, mode);
    if (el._rt !== h) el.innerHTML = el._rt = h;
  }
  const paint = (e) =>
    document.querySelectorAll(`[data-rt="${e.id}"]`).forEach((el) => paintEl(el, e));
  // Sichtbar gewordene Orte nachfragen; aufgerufen nach jedem Zeichnen von Liste, Tagesplan und Sheet
  const seen =
    'IntersectionObserver' in window
      ? new IntersectionObserver(
          (list) =>
            list.forEach((x) => {
              const e = byId.get(x.target.dataset.rt);
              if (x.isIntersecting && e) want(e);
            }),
          { rootMargin: '200px 0px' },
        )
      : null;
  const watched = new WeakSet();
  function scan() {
    document.querySelectorAll('[data-rt]').forEach((el) => {
      const e = byId.get(el.dataset.rt);
      if (!e) return;
      paintEl(el, e);
      if (!seen) want(e);
      else if (!watched.has(el)) {
        watched.add(el);
        seen.observe(el);
      }
    });
  }

  function open(e) {
    edit = { id: e.id, v: ownStars(e) ?? 0 };
    document.querySelectorAll(`[data-rt="${e.id}"][data-rt-mode="sheet"]`).forEach((el) => {
      el._rt = '';
      paintEl(el, e);
      el.scrollIntoView({ block: 'nearest' });
      el.querySelector('input')?.focus({ preventScroll: true });
    });
  }
  function closeEdit(e) {
    edit = null;
    if (e) paint(e);
  }
  document.addEventListener('input', (ev) => {
    const box = ev.target.closest?.('.rt-edit');
    if (!box || !edit) return;
    edit.v = Number(ev.target.value);
    box.querySelector('.rt-on').style.width = `${edit.v * 20}%`;
    box.querySelector('.rt-val').textContent = starText(edit.v);
    ev.target.setAttribute('aria-valuetext', starText(edit.v));
    haptic(5);
  });
  document.addEventListener('click', async (ev) => {
    const card = ev.target.closest?.('.rt-card');
    if (card) {
      // Frisch bestimmen: Original-Name oder Wikidata-Nummer können seit dem Zeichnen dazugekommen sein
      const a = acts.find((x) => String(x.id) === card.dataset.id);
      const e = a && entry(a);
      window.poiSheet?.openAct(+card.dataset.id);
      if (!e) return;
      await keysOf(e);
      open(e);
      return;
    }
    const btn = ev.target.closest?.('[data-rt-act]');
    const e = btn && byId.get(btn.closest('[data-rt]')?.dataset.rt);
    if (!e) return;
    const act = btn.dataset.rtAct;
    if (act === 'cancel') return closeEdit(e);
    if (act === 'edit') {
      await keysOf(e);
      return open(e);
    }
    const stars = act === 'del' ? null : edit?.v;
    if (stars === undefined) return;
    haptic();
    closeEdit(e);
    const ok = await save(e, stars);
    showToast(_t(!ok ? 'ratings.spaeter' : stars === null ? 'ratings.entfernt' : 'ratings.danke'));
  });
  window.addEventListener?.('online', () => {
    sendWaiting();
    scan();
  });
  setTimeout(sendWaiting, 4000);

  window.ratings = { html, key: (a) => entry(a)?.id, scan, reset: () => closeEdit(null) };
  if (places.length) {
    renderActs(); // Skript lädt nach app.js
    renderDayPlan();
  }
})();
