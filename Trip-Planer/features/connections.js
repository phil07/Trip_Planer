// ─── ECHTE BAHN- UND BUSVERBINDUNGEN (Transitous) ───────────────────────────
// Fahrplanauskunft für eine Etappe: Knopf „Verbindungen suchen“ in „Weiter nach …“.
// Quelle ist Transitous (transitous.org), ein freier, von Ehrenamtlichen betriebener Dienst. Seine Regeln:
// App ist Open Source und nicht kommerziell, Absender erkennbar, Quellen verlinkt, wenig Last. Deshalb wird
// nur auf Tippen gefragt, nie automatisch, und Antworten gelten für die Sitzung.
// Gesendet werden Start und Ziel auf ca. 100 m gerundet und die Uhrzeit.
(() => {
  'use strict';
  const API = 'https://api.transitous.org/api/v5/plan';
  const SOURCES = 'https://transitous.org/sources/';
  const CONTACT = 'https://github.com/phil07/Trip_Planer';
  const MODES = ['', 'Zug', 'Bus', 'Fähre'];
  const START_H = 8; // Suche ab 8 Uhr Ortszeit
  const KEEP = 15 * 60000; // danach darf dieselbe Suche neu fragen (Verspätungen)
  const state = new Map(); // Etappe (ID der Zielstation) → { sig, status, list, prev, next, at }

  const icon = (n, fb) => (typeof ico === 'function' ? ico(n, fb) : fb);
  const known = (v) => typeof v === 'string' && !!v;

  // Der Dienst will eine UTC-Zeit, die Zeitzone am Ort steht erst in der Antwort. Für den Einstieg genügt die
  // Sonnenzeit aus dem Längengrad (±2 Std.); „Früher“ und „Später“ blättern genau.
  function startTime(day, lng, now = Date.now()) {
    const t = Date.parse(`${day}T00:00:00Z`) + (START_H - Math.round(lng / 15)) * 36e5;
    return Number.isFinite(t) ? new Date(Math.max(t, now)).toISOString().slice(0, 19) + 'Z' : '';
  }
  const at3 = (p) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;

  // Shinkansen heißen in den Daten „のぞみ329号“ – lateinisch wie auf Anzeigen und Fahrkarten: „Nozomi 329“
  const SHINKANSEN = { のぞみ: 'Nozomi', ひかり: 'Hikari', こだま: 'Kodama', みずほ: 'Mizuho', さくら: 'Sakura', つばめ: 'Tsubame', はやぶさ: 'Hayabusa', はやて: 'Hayate', やまびこ: 'Yamabiko', なすの: 'Nasuno', つばさ: 'Tsubasa', こまち: 'Komachi', とき: 'Toki', たにがわ: 'Tanigawa', かがやき: 'Kagayaki', はくたか: 'Hakutaka', つるぎ: 'Tsurugi', あさま: 'Asama', かもめ: 'Kamome' }; // prettier-ignore
  const lineName = (n) =>
    n.replace(/^([\u3040-\u309f]+)(\d+)号$/, (all, w, no) =>
      SHINKANSEN[w] ? `${SHINKANSEN[w]} ${no}` : all,
    );

  // Antwort → schlanke Liste. Reine Fußwege und ausgefallene Fahrten fehlen.
  function parsePlan(json) {
    if (!Array.isArray(json?.itineraries)) throw new Error('Transitous: unerwartete Antwort');
    const list = json.itineraries
      .map((it) => {
        const legs = (Array.isArray(it?.legs) ? it.legs : []).filter((l) => l?.mode !== 'WALK');
        if (!legs.length || legs.some((l) => l.cancelled || !l.from || !l.to)) return null;
        const a = legs[0],
          b = legs[legs.length - 1];
        const dep = Date.parse(a.startTime),
          arr = Date.parse(b.endTime);
        if (!Number.isFinite(dep) || !Number.isFinite(arr) || arr < dep) return null;
        const late = (t, plan) => Math.round((Date.parse(t) - Date.parse(plan)) / 60000) || 0;
        const out = Date.parse(it.startTime),
          there = Date.parse(it.endTime);
        return {
          dep,
          arr,
          leave: Number.isFinite(out) ? Math.min(out, dep) : dep, // mit Fußweg zur Haltestelle
          there: Number.isFinite(there) ? Math.max(there, arr) : arr,
          depTz: known(a.from.tz) ? a.from.tz : '',
          arrTz: known(b.to.tz) ? b.to.tz : '',
          from: clean(String(a.from.name || '')),
          to: clean(String(b.to.name || '')),
          delay: a.realTime ? late(a.startTime, a.scheduledStartTime) : 0,
          changes: legs.length - 1,
          lines: legs.map((l) => ({
            mode: String(l.mode || ''),
            name: lineName(clean(String(l.displayName || l.routeShortName || l.agencyName || ''))),
          })),
        };
      })
      .filter(Boolean);
    return {
      list,
      prev: String(json.previousPageCursor || ''),
      next: String(json.nextPageCursor || ''),
    };
  }

  async function getJson(url) {
    const C = window.Capacitor;
    if (C?.isNativePlatform?.()) {
      // Android: Die Web-Ansicht hat keine eigene Webadresse als Absender – daher Kennung im User-Agent
      const H = C.registerPlugin ? C.registerPlugin('CapacitorHttp') : C.Plugins?.CapacitorHttp;
      const ver = String(self.APP_VERSION || '').replace(/[^\w.]/g, '');
      const r = await H.request({
        method: 'GET',
        url,
        headers: { 'User-Agent': `TripPlaner/${ver} (+${CONTACT})`, Accept: 'application/json' },
        connectTimeout: 15000,
        readTimeout: 25000,
        responseType: 'json',
      });
      if (r?.status !== 200) throw new Error(`Transitous HTTP ${r?.status}`);
      return typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
    }
    const r = await fetchWithTimeout(url, 25000);
    if (!r?.ok) throw new Error(`Transitous HTTP ${r?.status}`);
    return r.json();
  }

  async function ask(a, b, time, extra = {}) {
    const q = new URLSearchParams({
      fromPlace: at3(a),
      toPlace: at3(b),
      time,
      numItineraries: '4',
      maxPreTransitTime: '1800', // bis zu 30 Min. Fußweg zur Haltestelle
      maxPostTransitTime: '1800',
      language: _t('connections.sprachen'), // Namen möglichst lateinisch statt 東京
      detailedLegs: 'false',
      detailedTransfers: 'false',
      ...extra,
    });
    return parsePlan(await getJson(`${API}?${q}`));
  }

  // Uhrzeit am Ort → UTC. Zeitzone des Orts, sobald eine Antwort sie genannt hat, sonst Sonnenzeit.
  const zones = new Map(); // grobe Zelle (1°) → Zeitzone
  const cell = (p) => `${Math.round(p.lat)},${Math.round(p.lng)}`;
  function wallToUtc(day, hhmm, tz, lng) {
    const wall = Date.parse(`${day}T${hhmm}:00Z`);
    if (!tz) return wall - Math.round(lng / 15) * 36e5;
    const shown = (t) =>
      Date.parse(new Date(t).toLocaleString('sv-SE', { timeZone: tz }).replace(' ', 'T') + 'Z');
    let t = wall;
    for (let i = 0; i < 2; i++) t += wall - shown(t); // zweite Runde für die Zeitumstellung
    return t;
  }
  const isoSec = (t) => new Date(t).toISOString().slice(0, 19) + 'Z';
  // Verbindungen für einen Punkt im Tagesplan: rechtzeitig zur Uhrzeit, ohne Uhrzeit ab 9 Uhr bzw. ab jetzt.
  async function find({ a, b, day, time, cursor }) {
    const zone = () => zones.get(cell(b)) || '';
    const when = () => {
      const t = wallToUtc(day, time || '09:00', zone(), b.lng);
      return time ? t : Math.max(t, Date.now());
    };
    const go = () =>
      ask(a, b, isoSec(when()), {
        ...(time && { arriveBy: 'true' }),
        ...(cursor && { pageCursor: cursor }),
      });
    const known0 = zone(),
      t0 = when();
    let res = await go();
    const tz = res.list[0]?.arrTz;
    if (tz) zones.set(cell(b), tz);
    // Erst die Antwort nennt die Zeitzone: lag die Schätzung daneben, einmal mit der richtigen Zeit fragen
    if (tz && !known0 && !cursor && Math.abs(when() - t0) > 3e5) res = await go();
    return { ...res, target: time ? when() : 0 };
  }

  const sigOf = (info) => `${info.day}|${at3(info.a)}|${at3(info.b)}`;
  async function search(info, cursor = '') {
    const id = String(info.to.id),
      sig = sigOf(info),
      old = state.get(id);
    if (old?.status === 'load') return;
    const run = { ...(old?.sig === sig ? old : {}), sig, status: 'load' };
    state.set(id, run);
    paint(id);
    try {
      const res = await ask(
        info.a,
        info.b,
        startTime(info.day, info.a.lng),
        cursor ? { pageCursor: cursor } : {},
      );
      if (state.get(id) !== run) return;
      state.set(id, { sig, status: 'ok', ...res, at: Date.now() });
    } catch (e) {
      if (state.get(id) !== run) return;
      softErr(e, 'Verbindungen (Transitous)');
      state.set(id, { ...run, status: 'fail' });
    }
    paint(id);
  }

  const clock = (t, tz) => {
    const o = { hour: '2-digit', minute: '2-digit' };
    try {
      return new Intl.DateTimeFormat(uiLocale(), { ...o, ...(tz && { timeZone: tz }) }).format(t);
    } catch (e) {
      softErr(e);
      return new Intl.DateTimeFormat(uiLocale(), o).format(t);
    }
  };
  const isoIn = (t, tz) => {
    try {
      return new Intl.DateTimeFormat('en-CA', tz ? { timeZone: tz } : {}).format(t);
    } catch (e) {
      softErr(e);
      return new Date(t).toISOString().slice(0, 10);
    }
  };
  function duration(ms) {
    const m = Math.round(ms / 60000),
      h = Math.floor(m / 60);
    const min = _t('transit.misc.minuten', { m: m % 60 });
    return h ? _t('transit.misc.stunden', { h }) + (m % 60 ? ' ' + min : '') : min;
  }
  const lineIcon = (mode) =>
    /BUS|COACH/.test(mode)
      ? icon('bus', '🚌')
      : /FERRY/.test(mode)
        ? icon('boat', '⛴️')
        : /AIRPLANE/.test(mode)
          ? icon('airplane-tilt', '✈️')
          : icon('train-simple', '🚆');

  function rowHtml(c, day, extra = '') {
    const dDay = isoIn(c.dep, c.depTz),
      aDay = isoIn(c.arr, c.arrTz);
    const plus = Math.round((Date.parse(aDay) - Date.parse(dDay)) / 864e5);
    const sub = [
      duration(c.arr - c.dep),
      c.changes
        ? _t(c.changes === 1 ? 'connections.umstieg' : 'connections.umstiege', { n: c.changes })
        : _t('connections.direkt'),
      c.delay > 0 ? _t('connections.verspaetet', { n: c.delay }) : '',
    ].filter(Boolean);
    return `<li class="tc-row">
      <div class="tc-time"><b>${esc(clock(c.dep, c.depTz))} – ${esc(clock(c.arr, c.arrTz))}</b>${plus > 0 ? `<small>${esc(_t('connections.plusTage', { n: plus }))}</small>` : ''}${dDay === day ? '' : `<small>${esc(new Date(dDay + 'T12:00').toLocaleDateString(uiLocale(), { weekday: 'short', day: 'numeric', month: 'short' }))}</small>`}</div>
      <div class="tc-sub">${esc(sub.join(' · '))}</div>
      <div class="tc-lines">${c.lines.map((l) => `<span>${lineIcon(l.mode)}${esc(l.name)}</span>`).join('')}</div>
      <div class="tc-sub">${esc(c.from)} → ${esc(c.to)}</div>${extra}</li>`;
  }

  // Suchbar: öffentliches Verkehrsmittel (oder noch keins gewählt), beide Orte bekannt, Tag nicht vorbei
  const usable = (info) =>
    !!info?.a && !!info.b && !!info.day && info.day >= todayISO() &&
    info.km >= 2 && MODES.includes(transportMode(info.to.transport).label); // prettier-ignore

  function inner(info) {
    const s = state.get(String(info.to.id));
    const cur = s && s.sig === sigOf(info) ? s : null;
    const btn = (act, ic, key, dis = false) =>
      `<button type="button" class="transit-link" data-tc-act="${act}"${dis ? ' disabled' : ''}>${ic}<span>${_t('connections.' + key)}</span></button>`;
    if (!cur) return btn('go', icon('magnifying-glass', '🔍'), 'suchen');
    const load = cur.status === 'load';
    const list = cur.list || [];
    const msg = load ? 'laedt' : cur.status === 'fail' ? 'fehler' : list.length ? '' : 'keine';
    return `<div class="tc-head">${_t('connections.titel')}</div>
      ${list.length ? `<ul class="tc-list">${list.map((c) => rowHtml(c, info.day)).join('')}</ul>` : ''}
      ${msg ? `<p class="transit-basis" role="status">${_t('connections.' + msg)}</p>` : ''}
      ${list.length ? `<div class="tc-page">${cur.prev ? btn('prev', icon('caret-left', '‹'), 'frueher', load) : ''}${cur.next ? btn('next', icon('caret-right', '›'), 'spaeter', load) : ''}</div>` : load ? '' : btn('go', icon('arrow-clockwise', '↻'), 'nochmal')}
      <p class="transit-basis">${_t('connections.hinweis')} <a href="${SOURCES}" target="_blank" rel="noopener">${_t('connections.quelle')}</a></p>`;
  }
  function html(info, idx) {
    return usable(info)
      ? `<div class="tc" data-tc="${Number(info.to.id)}" data-tc-i="${Number(idx)}">${inner(info)}</div>`
      : '';
  }
  function paint(id) {
    document.querySelectorAll(`.tc[data-tc="${CSS.escape(id)}"]`).forEach((el) => {
      const info = window.transit?.legInfo(Number(el.dataset.tcI));
      if (info && String(info.to.id) === id) el.innerHTML = inner(info);
    });
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-tc-act]');
    const box = b?.closest('.tc');
    if (!box) return;
    const info = window.transit?.legInfo(Number(box.dataset.tcI));
    if (!info || String(info.to.id) !== box.dataset.tc || !usable(info)) return;
    const s = state.get(box.dataset.tc);
    const act = b.dataset.tcAct;
    search(info, act === 'go' ? '' : s?.[act] || '');
  });

  // Alte Ergebnisse beim nächsten Zeichnen verwerfen, statt überholte Zeiten zu zeigen
  function connections(info, idx) {
    const s = state.get(String(info?.to?.id));
    if (s?.status === 'ok' && Date.now() - s.at > KEEP) state.delete(String(info.to.id));
    return html(info, idx);
  }
  window.connections = { html: connections, find, rowHtml, clock, SOURCES };
})();
