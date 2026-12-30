// ─── NATURGEFAHREN (weltweit) ───────────────────────────────────────────────
// Erdbeben: in Japan die Listen der Japan Meteorological Agency (JMA, mit Tsunami-Warnungen und gemessener
// Intensität), überall sonst die weltweite Liste des US-Erdbebendienstes USGS (ab Stärke 4,5).
// Stürme, Überschwemmungen, Vulkane, Waldbrände: GDACS (Vereinte Nationen und EU-Kommission), weltweit.
// Geladen werden immer die ganzen Listen – der Abstand zu Station oder Standort wird nur auf dem Gerät
// berechnet, es geht kein Ort hinaus. Reine Information bei geöffneter App, kein Frühwarnsystem.
// Ein Fehler beim Laden darf nie wie „keine Warnung“ aussehen → eigener Zustand mit Hinweis.
(function () {
  'use strict';
  const QUAKES = 'https://www.jma.go.jp/bosai/quake/data/list.json';
  const TSUNAMI = 'https://www.jma.go.jp/bosai/tsunami/data/list.json';
  const USGS = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson';
  const GDACS = 'https://www.gdacs.org/gdacsapi/api/events/geteventlist/EVENTS4APP';
  const LINK = {
    world: 'https://earthquake.usgs.gov/earthquakes/map/',
    tsunamiWorld: 'https://www.tsunami.gov/',
    gdacs: 'https://www.gdacs.org/',
    quake: 'https://www.data.jma.go.jp/multi/quake/index.html?lang=en',
    tsunami: 'https://www.data.jma.go.jp/multi/tsunami/index.html?lang=en',
  };
  const HIDE_KEY = 'tp_quake_hidden';
  const EVERY = 5 * 60000; // so oft höchstens laden
  const HAZ_EVERY = 30 * 60000; // GDACS wird seltener aktualisiert
  const HAZ_STALE = 3 * 36e5;
  const AREA_KM = 1000; // Umkreis für die Listen in den Notfall-Infos
  const STALE = 15 * 60000; // ältere Daten gelten nicht mehr als aktueller Stand
  const HOUR = 36e5;
  // Japanische Intensitätsskala (Shindo) als Rang
  const RANK = { 1: 1, 2: 2, 3: 3, 4: 4, '5-': 5, '5+': 6, '6-': 7, '6+': 8, 7: 9 };

  // „+43.7+147.0-40000/“ (Grad) oder „+4341.3+14658.7-52000/“ (Grad und Minuten)
  function parseCod(cod) {
    const m = /^([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/.exec(String(cod || ''));
    if (!m) return null;
    let [lat, lng] = [Number(m[1]), Number(m[2])];
    const minutes = (v) => {
      const deg = Math.trunc(v / 100);
      return deg + (v - deg * 100) / 60;
    };
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) [lat, lng] = [minutes(lat), minutes(lng)];
    return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  }
  const clean1 = (s) =>
    String(s || '')
      .replace(/[\u200b-\u200f\ufeff]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);

  // Mehrere Meldungen je Beben (Schnellmeldung, Ort, Nachträge) zu einem Eintrag zusammenfassen
  function parseQuakes(list, now = Date.now()) {
    if (!Array.isArray(list)) throw new Error('JMA: unerwartete Erdbebenliste');
    const by = new Map();
    [...list]
      .filter((x) => x && typeof x === 'object' && x.eid && x.ift !== '取消')
      .sort((a, b) => String(a.ctt).localeCompare(String(b.ctt)))
      .forEach((x) => {
        const at = Date.parse(x.at);
        if (!Number.isFinite(at) || at > now + HOUR) return;
        const q = by.get(x.eid) || { id: String(x.eid), at, rank: 0, maxi: '' };
        const pos = parseCod(x.cod);
        if (pos) Object.assign(q, pos);
        if (clean1(x.en_anm)) q.name = clean1(x.en_anm);
        if (clean1(x.anm)) q.nameJa = clean1(x.anm);
        const mag = parseFloat(x.mag);
        if (Number.isFinite(mag)) q.mag = mag;
        if (RANK[x.maxi]) Object.assign(q, { rank: RANK[x.maxi], maxi: String(x.maxi) });
        by.set(x.eid, q);
      });
    return [...by.values()]
      .filter((q) => q.rank && Number.isFinite(q.lat))
      .map((q) => ({ ...q, reach: reach(q.rank) }))
      .sort((a, b) => b.at - a.at);
  }

  // USGS: weltweite Liste (GeoJSON). Ohne gemessene Intensität zählt die Stärke.
  const reachMag = (m) => (m >= 7 ? 500 : m >= 6 ? 250 : m >= 5 ? 100 : 50);
  function parseUsgs(json) {
    if (!Array.isArray(json?.features)) throw new Error('USGS: unerwartete Erdbebenliste');
    return json.features
      .map((f) => {
        const p = f?.properties || {};
        const [lng, lat] = f?.geometry?.coordinates || [];
        return { id: String(f?.id || ''), at: Number(p.time), lat, lng, mag: Number(p.mag), name: clean1(p.place), type: p.type }; // prettier-ignore
      })
      .filter(
        (q) =>
          q.id &&
          q.type === 'earthquake' &&
          [q.at, q.lat, q.lng].every(Number.isFinite) &&
          q.mag >= 4.5,
      )
      .map(({ type, ...q }) => ({ ...q, reach: reachMag(q.mag) }))
      .sort((a, b) => b.at - a.at);
  }

  // GDACS: laufende Stürme (jede Stufe) sowie Überschwemmungen, Vulkane und Waldbrände ab Stufe Orange.
  // Erdbeben kommen von oben, Dürren sind für Reisende keine akute Gefahr.
  const LEVEL = { Green: 0, Orange: 1, Red: 2 };
  const KIND = { TC: ['hurricane', '🌀'], FL: ['waves', '🌊'], VO: ['mountains', '🌋'], WF: ['fire', '🔥'] }; // prettier-ignore
  function parseHazards(json) {
    if (!Array.isArray(json?.features)) throw new Error('GDACS: unerwartete Liste');
    return json.features
      .map((f) => {
        const p = f?.properties || {};
        const [lng, lat] = f?.geometry?.coordinates || [];
        const level = LEVEL[p.alertlevel];
        if (!KIND[p.eventtype] || level === undefined || String(p.iscurrent) !== 'true')
          return null;
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        if (!level && p.eventtype !== 'TC') return null;
        const url = String(p.url?.report || '');
        return {
          id: `${p.eventtype}${p.eventid}|${level}`,
          type: p.eventtype,
          level,
          lat,
          lng,
          name: p.eventtype === 'TC' ? clean1(p.eventname) : clean1(p.country),
          at: Date.parse(`${String(p.datemodified || '').slice(0, 19)}Z`),
          cc: (Array.isArray(p.affectedcountries) ? p.affectedcountries : [])
            .map((c) => String(c?.iso2 || '').toLowerCase())
            .filter(Boolean),
          url: url.startsWith('https://www.gdacs.org/') ? url : LINK.gdacs,
        };
      })
      .filter(Boolean)
      .sort((a, b) => b.level - a.level);
  }
  // Betrifft die Meldung das Reiseland oder die Umgebung?
  function hazardsFor(list, ref, cc) {
    return list
      .map((h) => ({
        ...h,
        km: ref ? Math.round(distanceKm(ref.lat, ref.lng, h.lat, h.lng)) : null,
      }))
      .filter((h) => (cc && h.cc.includes(cc)) || (h.km !== null && h.km <= AREA_KM))
      .sort((a, b) => b.level - a.level || (a.km ?? 1e9) - (b.km ?? 1e9));
  }
  // Auf der Startseite nur, was nah und mindestens Stufe Orange ist
  const hazardNear = (h) => h.level > 0 && h.km !== null && h.km <= (h.type === 'TC' ? 800 : 300);

  // 3 = große Tsunami-Warnung, 2 = Warnung, 1 = Hinweis (Strand verlassen), 0 = nichts davon
  // („津波予報“ = geringe Meeresspiegeländerung und „解除“ = aufgehoben sind keine Warnungen).
  function tsunamiLevel(kind) {
    const k = String(kind || '');
    if (k.includes('解除')) return 0;
    if (k.includes('大津波警報')) return 3;
    if (k.includes('津波警報')) return 2;
    return k.includes('津波注意報') ? 1 : 0;
  }
  // Je Ereignis zählt nur die neueste Meldung; eine spätere (auch Aufhebung) ersetzt die frühere.
  function parseTsunami(list, now = Date.now()) {
    if (!Array.isArray(list)) throw new Error('JMA: unerwartete Tsunamiliste');
    const seen = new Set();
    let best = null;
    [...list]
      .filter((x) => x && typeof x === 'object')
      .sort((a, b) => String(b.ctt).localeCompare(String(a.ctt)))
      .forEach((x) => {
        const ids = String(x.eid || '').match(/\d{14}/g) || [String(x.eid || x.ctt)];
        const known = ids.some((i) => seen.has(i));
        ids.forEach((i) => seen.add(i));
        const at = Date.parse(x.rdt);
        if (known || x.ift === '取消' || !(now - at < 48 * HOUR)) return;
        const kinds = Array.isArray(x.kind) ? x.kind : [];
        const level = Math.max(0, ...kinds.map((k) => tsunamiLevel(k?.kind)));
        if (level && (!best || level > best.level))
          best = { level, at, name: clean1(x.en_anm), id: `${ids[0]}|${level}` };
      });
    return best;
  }

  // Wie weit ein Beben für den Reisenden wichtig ist: je stärker, desto weiter
  const reach = (rank) => (rank >= 5 ? 500 : rank === 4 ? 250 : rank === 3 ? 80 : 0);
  function nearQuake(quakes, ref, now = Date.now()) {
    if (!ref) return null;
    return (
      quakes
        .filter((q) => now - q.at < 12 * HOUR)
        .map((q) => ({ ...q, km: Math.round(distanceKm(ref.lat, ref.lng, q.lat, q.lng)) }))
        .filter((q) => q.km <= q.reach)
        .sort((a, b) => b.reach - a.reach || b.at - a.at)[0] || null
    );
  }

  // ── Zustand ──
  let data = null; // { src, quakes, tsunami, t }
  let failed = false,
    busy = null,
    tried = 0;
  let haz = null, // { list, t }
    hazFailed = false,
    hazTried = 0;
  const country = () => (typeof tripCountry === 'string' ? tripCountry.trim() : '');
  const inJapan = () => country() === 'Japan';
  const src = () => (inJapan() ? 'jma' : 'usgs');
  const countryCode = () =>
    country() && typeof langForCountry === 'function' ? langForCountry(country()).cc || '' : '';
  const onTrip = () => {
    const p = places.length ? tripPosition() : null;
    return !!p && (p.cur >= 0 || p.leg >= 0 || p.inRet);
  };
  const viewOpen = () => !!document.getElementById('view-emergency')?.classList.contains('active');
  const wanted = () => (!!country() || places.length > 0) && (onTrip() || viewOpen());
  const cur = () => (data && data.src === src() ? data : null); // Liste passt zum Reiseland
  const fresh = () => !!cur() && !failed && Date.now() - data.t < STALE;
  const hazFresh = () => !!haz && !hazFailed && Date.now() - haz.t < HAZ_STALE;

  // Bezugspunkt: eigener Standort (falls die App ihn schon kennt und er zur Reise passt), sonst die Station
  function refPoint() {
    const p = places.length ? tripPosition() : null;
    const st = p
      ? places[p.cur >= 0 ? p.cur : p.next >= 0 ? p.next : p.inRet ? places.length - 1 : 0]
      : null;
    const at =
      st && Number.isFinite(st.lat) && Number.isFinite(st.lng)
        ? { lat: st.lat, lng: st.lng, name: clean(String(st.name)) }
        : null;
    const u = typeof userLocation !== 'undefined' ? userLocation : null;
    if (at && u && Number.isFinite(u.lat) && distanceKm(u.lat, u.lng, at.lat, at.lng) < AREA_KM)
      return { lat: u.lat, lng: u.lng, name: '' };
    return at;
  }

  async function getJson(url) {
    const res = await fetchWithTimeout(url, 10000, { cache: 'no-cache' });
    if (!res?.ok) throw new Error(`${new URL(url).hostname} HTTP ${res?.status}`);
    return res.json();
  }
  async function loadQuakes(from) {
    try {
      const [q, t] = await Promise.all(
        from === 'jma' ? [getJson(QUAKES), getJson(TSUNAMI)] : [getJson(USGS)],
      );
      data =
        from === 'jma'
          ? { src: from, quakes: parseQuakes(q), tsunami: parseTsunami(t), t: Date.now() }
          : { src: from, quakes: parseUsgs(q), tsunami: null, t: Date.now() };
      failed = false;
    } catch (e) {
      failed = true;
      softErr(e, 'Erdbeben');
    }
  }
  async function loadHazards() {
    try {
      haz = { list: parseHazards(await getJson(GDACS)), t: Date.now() };
      hazFailed = false;
    } catch (e) {
      hazFailed = true;
      softErr(e, 'Naturgefahren (GDACS)');
    }
  }
  function refresh(force) {
    if (!wanted()) {
      render();
      return Promise.resolve();
    }
    if (busy) return busy;
    const from = src();
    const now = Date.now();
    const jobs = [];
    if (force || now - tried >= EVERY || (data && data.src !== from)) {
      tried = now;
      jobs.push(loadQuakes(from));
    }
    if (force || now - hazTried >= (hazFailed ? EVERY : HAZ_EVERY)) {
      hazTried = now;
      jobs.push(loadHazards());
    }
    if (!jobs.length) {
      render();
      return Promise.resolve();
    }
    busy = Promise.all(jobs).finally(() => {
      busy = null;
      if (from !== src())
        refresh(); // Reiseland inzwischen gewechselt
      else render();
    });
    return busy;
  }

  // ── Anzeige ──
  const icon = (n, fb) => `<i class="ph ph-${n}" data-fb="${fb}" aria-hidden="true"></i>`;
  function ago(t) {
    const m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 60) return _t('quake.vorMin', { m });
    const h = Math.round(m / 60);
    return h < 48 ? _t('quake.vorStd', { h }) : _t('quake.vorTagen', { d: Math.round(h / 24) });
  }
  const magText = (q) =>
    Number.isFinite(q.mag)
      ? _t('quake.staerke', { mag: q.mag.toFixed(1).replace('.', _t('quake.komma')) })
      : _t('quake.beben');
  const whereText = (km, ref) =>
    km == null || !ref
      ? ''
      : ref.name
        ? _t('quake.kmVon', { km, name: ref.name })
        : _t('quake.kmVonDir', { km });
  // Wirbelsturm: Eigenname; sonst Länder in der App-Sprache (GDACS liefert sie nur englisch)
  const hazTitle = (h) => {
    const lands = h.type === 'TC' ? '' : h.cc.map((c) => regionName(c, getLanguage())).filter(Boolean).slice(0, 4).join(', '); // prettier-ignore
    const name = lands || h.name;
    return _t('quake.typ' + h.type) + (name ? ' ' + name : '');
  };
  // Japanische Skala: „5-“/„5+“ heißen auf Japanisch 5弱/5強
  const shindo = (m) =>
    _t('quake.shindo', {
      maxi: getLanguage() === 'ja' ? m.replace('-', '弱').replace('+', '強') : m,
    });
  const hidden = () => readJsonKey(HIDE_KEY, Array.isArray, []);

  function renderHome() {
    const intro = document.querySelector('#view-home .home-intro');
    if (!intro) return;
    const items = [];
    const onNow = onTrip();
    const ref = onNow ? refPoint() : null;
    const off = hidden();
    const oldNote = (ok, t) => (ok ? '' : _t('quake.standAlt', { ago: ago(t) }));
    if (cur() && onNow) {
      const old = oldNote(fresh(), data.t);
      const ts = data.tsunami;
      if (ts && Date.now() - ts.at < 48 * HOUR && !off.includes('t' + ts.id))
        items.push({
          key: 't' + ts.id,
          cls: ts.level > 1 ? ' is-severe' : '',
          ic: icon('waves', '🌊'),
          title: _t('quake.tsunami' + ts.level),
          sub: _t(ts.level > 1 ? 'quake.tsunamiTun' : 'quake.tsunamiTunHinweis'),
          old,
        });
      const q = nearQuake(data.quakes, ref);
      if (q && !off.includes('q' + q.id))
        items.push({
          key: 'q' + q.id,
          cls: '',
          ic: icon('pulse', '〰️'),
          title: _t('quake.bannerTitel', { mag: magText(q), ago: ago(q.at) }),
          sub: [
            whereText(q.km, ref) +
              (q.maxi ? _t('rest2.modB.komma') + shindo(q.maxi) : '') +
              _t('rest2.modB.punkt'),
            _t('quake.nachbeben'),
            // Außerhalb Japans hat die App keine Tsunami-Warnungen – bei starken Beben allgemeiner Rat
            !inJapan() && q.mag >= 6.5 ? _t('quake.kuesteTun') : '',
          ]
            .filter(Boolean)
            .join(' '),
          old,
        });
    }
    if (haz && onNow)
      hazardsFor(haz.list, ref, countryCode())
        .filter((h) => hazardNear(h) && !off.includes('h' + h.id))
        .slice(0, 2)
        .forEach((h) =>
          items.push({
            key: 'h' + h.id,
            cls: '',
            ic: icon(...KIND[h.type]),
            title: hazTitle(h),
            sub: `${_t('quake.stufe' + h.level)} · ${whereText(h.km, ref)}${_t('rest2.modB.punktLeer')}${_t('quake.behoerden')}`,
            old: oldNote(hazFresh(), haz.t),
          }),
        );
    let box = document.getElementById('homeQuake');
    const html = items
      .map(
        (i) => `<div class="qk-banner${i.cls}">
          <button type="button" class="qk-open" data-qk-open>
            <span class="qk-ico">${i.ic}</span>
            <span class="qk-text"><b>${esc(i.title)}</b><span>${esc(i.sub)}</span>${
              i.old ? `<span>${esc(i.old)}</span>` : ''
            }</span>
          </button>
          <button type="button" class="qk-close" data-qk-hide="${esc(i.key)}" aria-label="${_t('quake.ausblenden')}">${icon('x', '✕')}</button>
        </div>`,
      )
      .join('');
    if (!html) return box?.remove();
    if (!box) {
      box = document.createElement('div');
      box.id = 'homeQuake';
      box.setAttribute('role', 'alert');
      intro.appendChild(box);
    }
    if (box.dataset.sig !== html) {
      box.dataset.sig = html; // unverändert nicht neu zeichnen – sonst liest der Screenreader es erneut vor
      box.innerHTML = html;
    }
  }

  const rowHtml = (ic, title, sub, num = '', url = '') => {
    const inner = `<span class="em-row-ico">${ic}</span>
      <span class="em-row-text"><span class="em-row-title">${esc(title)}</span><span class="em-row-sub">${esc(sub.filter(Boolean).join(' · '))}</span></span>
      <span class="em-row-num">${esc(num)}</span>`;
    return url
      ? `<a class="em-row" href="${esc(url)}" target="_blank" rel="noopener">${inner}</a>`
      : `<div class="em-row">${inner}</div>`;
  };
  function quakesHtml(ref) {
    const jma = inJapan();
    const d = cur();
    if (!d) return `<div class="em-hint">${_t(failed ? 'quake.fehler' : 'quake.laedt')}</div>`;
    const ts = d.tsunami;
    const rows = d.quakes
      .filter((q) => Date.now() - q.at < 7 * 24 * HOUR)
      .map((q) => ({
        ...q,
        km: ref ? Math.round(distanceKm(ref.lat, ref.lng, q.lat, q.lng)) : null,
      }))
      .filter((q) => (jma ? q.rank >= 3 : q.km === null || q.km <= AREA_KM))
      .slice(0, 5);
    const state = ts
      ? `<div class="qk-state is-on${ts.level > 1 ? ' is-severe' : ''}">${icon('waves', '🌊')}<span><b>${_t('quake.tsunami' + ts.level)}</b> ${_t(ts.level > 1 ? 'quake.tsunamiTun' : 'quake.tsunamiTunHinweis')}</span></div>`
      : jma && fresh()
        ? `<div class="qk-state">${icon('waves', '🌊')}<span>${_t('quake.keinTsunami')}</span></div>`
        : '';
    return `${fresh() ? '' : `<div class="em-hint">${_t('quake.fehler')}</div>`}${state}
      <div class="em-hint">${_t(jma ? 'quake.stand' : 'quake.standWelt', { ago: ago(d.t) })}</div>
      ${
        rows.length
          ? rows
              .map((q) =>
                rowHtml(
                  icon('pulse', '〰️'),
                  (getLanguage() === 'ja' && q.nameJa) || q.name || _t('quake.beben'),
                  [ago(q.at), q.maxi ? shindo(q.maxi) : '', whereText(q.km, ref)],
                  Number.isFinite(q.mag)
                    ? 'M ' + q.mag.toFixed(1).replace('.', _t('quake.komma'))
                    : '',
                ),
              )
              .join('')
          : `<div class="em-hint">${_t(jma ? 'quake.keineBeben' : 'quake.keineBebenWelt')}</div>`
      }`;
  }
  function hazardsHtml(ref) {
    if (!haz)
      return `<div class="em-hint">${_t(hazFailed ? 'quake.fehlerGefahren' : 'quake.laedt')}</div>`;
    const rows = hazardsFor(haz.list, ref, countryCode()).slice(0, 5);
    return `${hazFresh() ? '' : `<div class="em-hint">${_t('quake.fehlerGefahren')} ${_t('quake.standAlt', { ago: ago(haz.t) })}${_t('rest2.modB.punkt')}</div>`}${
      rows.length
        ? rows
            .map((h) =>
              rowHtml(
                icon(...KIND[h.type]),
                hazTitle(h),
                [
                  _t('quake.stufe' + h.level),
                  whereText(h.km, ref),
                  Number.isFinite(h.at) ? ago(h.at) : '',
                ],
                '',
                h.url,
              ),
            )
            .join('')
        : hazFresh()
          ? `<div class="em-hint">${_t('quake.keineGefahren')}</div>`
          : ''
    }`;
  }
  function cardHtml() {
    const jma = inJapan();
    const ref = refPoint();
    const link = (url, key) =>
      `<a href="${getLanguage() === 'ja' ? url.replace('lang=en', 'lang=jp') : url}" target="_blank" rel="noopener">${_t('quake.' + key)}</a>`;
    return `<div class="em-card-head"><div class="home-card-title">${_t('quake.titel')}</div>
      <button type="button" class="em-edit-btn" data-qk-reload>${icon('arrow-clockwise', '↻')} ${_t('quake.aktualisieren')}</button></div>
      <div class="qk-sub">${_t(jma ? 'quake.kopfJapan' : 'quake.kopfBeben')}</div>${quakesHtml(ref)}
      <div class="qk-sub">${_t('quake.kopfGefahren')}</div>${hazardsHtml(ref)}
      <div class="em-note">${_t(jma ? 'quake.hinweis' : 'quake.hinweisWelt')}</div>
      <div class="qk-links">${jma ? link(LINK.tsunami, 'linkTsunami') + link(LINK.quake, 'linkBeben') : link(LINK.tsunamiWorld, 'linkTsunamiWelt') + link(LINK.world, 'linkBebenWelt')}${link(LINK.gdacs, 'linkGefahren')}</div>`;
  }
  function renderCard() {
    const c = document.getElementById('emQuake');
    if (c) c.innerHTML = cardHtml();
  }
  function render() {
    renderHome();
    renderCard();
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest?.('[data-qk-open],[data-qk-hide],[data-qk-reload]');
    if (!el) return;
    if (el.hasAttribute('data-qk-open')) switchView('view-emergency');
    else if (el.hasAttribute('data-qk-reload')) refresh(true);
    else {
      writeJson(HIDE_KEY, [...hidden(), el.dataset.qkHide].slice(-20));
      renderHome();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
  document.addEventListener('tp:langchange', render);
  window.addEventListener('online', () => refresh(true));
  setInterval(() => {
    if (document.visibilityState === 'visible') refresh();
  }, EVERY);
  setTimeout(refresh, 1500); // nach dem ersten Bildaufbau

  window.quake = { refresh, render, renderCard };
})();
