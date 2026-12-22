// ─── ERDBEBEN & TSUNAMI (nur Japan) ─────────────────────────────────────────
// Quelle: öffentliche Listen der Japan Meteorological Agency (JMA). Geladen wird immer die Liste für ganz
// Japan – der Abstand zu Station oder Standort wird nur auf dem Gerät berechnet, es geht kein Ort hinaus.
// Reine Information bei geöffneter App, kein Frühwarnsystem: Das steht auch so in der Karte.
// Ein Fehler beim Laden darf nie wie „keine Warnung“ aussehen → eigener Zustand mit Hinweis.
(function () {
  'use strict';
  const QUAKES = 'https://www.jma.go.jp/bosai/quake/data/list.json';
  const TSUNAMI = 'https://www.jma.go.jp/bosai/tsunami/data/list.json';
  const LINK = {
    quake: 'https://www.data.jma.go.jp/multi/quake/index.html?lang=en',
    tsunami: 'https://www.data.jma.go.jp/multi/tsunami/index.html?lang=en',
  };
  const HIDE_KEY = 'tp_quake_hidden';
  const EVERY = 5 * 60000; // so oft höchstens laden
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
        const mag = parseFloat(x.mag);
        if (Number.isFinite(mag)) q.mag = mag;
        if (RANK[x.maxi]) Object.assign(q, { rank: RANK[x.maxi], maxi: String(x.maxi) });
        by.set(x.eid, q);
      });
    return [...by.values()]
      .filter((q) => q.rank && Number.isFinite(q.lat))
      .sort((a, b) => b.at - a.at);
  }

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
        .filter((q) => q.km <= reach(q.rank))
        .sort((a, b) => b.rank - a.rank || b.at - a.at)[0] || null
    );
  }

  // ── Zustand ──
  let data = null; // { quakes, tsunami, t }
  let failed = false,
    busy = null,
    tried = 0;
  const inJapan = () => typeof tripCountry === 'string' && tripCountry.trim() === 'Japan';
  const onTrip = () => {
    const p = places.length ? tripPosition() : null;
    return !!p && (p.cur >= 0 || p.leg >= 0 || p.inRet);
  };
  const viewOpen = () => !!document.getElementById('view-emergency')?.classList.contains('active');
  const wanted = () => inJapan() && (onTrip() || viewOpen());
  const fresh = () => !!data && !failed && Date.now() - data.t < STALE;

  // Bezugspunkt: eigener Standort (falls die App ihn schon kennt), sonst die aktuelle Station
  function refPoint() {
    const u = typeof userLocation !== 'undefined' ? userLocation : null;
    if (u && u.lat > 20 && u.lat < 46.5 && u.lng > 122 && u.lng < 154)
      return { lat: u.lat, lng: u.lng, name: '' };
    const p = places.length ? tripPosition() : null;
    if (!p) return null;
    const st = places[p.cur >= 0 ? p.cur : p.next >= 0 ? p.next : p.inRet ? places.length - 1 : 0];
    return st && Number.isFinite(st.lat) && Number.isFinite(st.lng)
      ? { lat: st.lat, lng: st.lng, name: clean(String(st.name)) }
      : null;
  }

  async function getJson(url) {
    const res = await fetchWithTimeout(url, 10000, { cache: 'no-cache' });
    if (!res?.ok) throw new Error('JMA HTTP ' + res?.status);
    return res.json();
  }
  function refresh(force) {
    if (!wanted()) {
      render();
      return Promise.resolve();
    }
    if (busy) return busy;
    if (!force && Date.now() - tried < EVERY) {
      render();
      return Promise.resolve();
    }
    tried = Date.now();
    busy = Promise.all([getJson(QUAKES), getJson(TSUNAMI)])
      .then(([q, t]) => {
        data = { quakes: parseQuakes(q), tsunami: parseTsunami(t), t: Date.now() };
        failed = false;
      })
      .catch((e) => {
        failed = true;
        softErr(e, 'Erdbeben (JMA)');
      })
      .finally(() => {
        busy = null;
        render();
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
  const hidden = () => readJsonKey(HIDE_KEY, Array.isArray, []);

  function renderHome() {
    const intro = document.querySelector('#view-home .home-intro');
    if (!intro) return;
    const items = [];
    if (data && inJapan() && onTrip()) {
      const off = hidden();
      const ts = data.tsunami;
      if (ts && Date.now() - ts.at < 48 * HOUR && !off.includes('t' + ts.id))
        items.push({
          key: 't' + ts.id,
          cls: ts.level > 1 ? ' is-severe' : '',
          ic: icon('waves', '🌊'),
          title: _t('quake.tsunami' + ts.level),
          sub: _t(ts.level > 1 ? 'quake.tsunamiTun' : 'quake.tsunamiTunHinweis'),
        });
      const ref = refPoint();
      const q = nearQuake(data.quakes, ref);
      if (q && !off.includes('q' + q.id))
        items.push({
          key: 'q' + q.id,
          cls: '',
          ic: icon('pulse', '〰️'),
          title: _t('quake.bannerTitel', { mag: magText(q), ago: ago(q.at) }),
          sub: _t(ref.name ? 'quake.bannerKmVon' : 'quake.bannerKmVonDir', {
            km: q.km,
            name: ref.name,
            maxi: q.maxi,
          }),
        });
    }
    let box = document.getElementById('homeQuake');
    const html = items
      .map(
        (i) => `<div class="qk-banner${i.cls}">
          <button type="button" class="qk-open" data-qk-open>
            <span class="qk-ico">${i.ic}</span>
            <span class="qk-text"><b>${esc(i.title)}</b><span>${esc(i.sub)}</span>${
              fresh() ? '' : `<span>${esc(_t('quake.standAlt', { ago: ago(data.t) }))}</span>`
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

  function cardHtml() {
    const head = `<div class="em-card-head"><div class="home-card-title">${_t('quake.titel')}</div>
      <button type="button" class="em-edit-btn" data-qk-reload>${icon('arrow-clockwise', '↻')} ${_t('quake.aktualisieren')}</button></div>`;
    const foot = `<div class="em-note">${_t('quake.hinweis')}</div>
      <div class="qk-links"><a href="${LINK.tsunami}" target="_blank" rel="noopener">${_t('quake.linkTsunami')}</a>
      <a href="${LINK.quake}" target="_blank" rel="noopener">${_t('quake.linkBeben')}</a></div>`;
    let body;
    if (!data) {
      body = `<div class="em-hint">${_t(failed ? 'quake.fehler' : 'quake.laedt')}</div>`;
    } else {
      const ts = data.tsunami;
      const ref = refPoint();
      const rows = data.quakes
        .filter((q) => q.rank >= 3 && Date.now() - q.at < 7 * 24 * HOUR)
        .slice(0, 5);
      const state = ts
        ? `<div class="qk-state is-on${ts.level > 1 ? ' is-severe' : ''}">${icon('waves', '🌊')}<span><b>${_t('quake.tsunami' + ts.level)}</b> ${_t(ts.level > 1 ? 'quake.tsunamiTun' : 'quake.tsunamiTunHinweis')}</span></div>`
        : fresh()
          ? `<div class="qk-state">${icon('waves', '🌊')}<span>${_t('quake.keinTsunami')}</span></div>`
          : '';
      body = `${fresh() ? '' : `<div class="em-hint">${_t('quake.fehler')}</div>`}${state}
        <div class="em-hint">${_t('quake.stand', { ago: ago(data.t) })}</div>
        ${
          rows.length
            ? rows
                .map((q) => {
                  const km = ref ? Math.round(distanceKm(ref.lat, ref.lng, q.lat, q.lng)) : null;
                  const sub = [
                    ago(q.at),
                    _t('quake.shindo', { maxi: q.maxi }),
                    km == null
                      ? ''
                      : ref.name
                        ? _t('quake.kmVon', { km, name: ref.name })
                        : _t('quake.kmVonDir', { km }),
                  ].filter(Boolean);
                  return `<div class="em-row"><span class="em-row-ico">${icon('pulse', '〰️')}</span>
                    <span class="em-row-text"><span class="em-row-title">${esc(q.name || _t('quake.beben'))}</span><span class="em-row-sub">${esc(sub.join(' · '))}</span></span>
                    <span class="em-row-num">${Number.isFinite(q.mag) ? 'M ' + esc(q.mag.toFixed(1).replace('.', _t('quake.komma'))) : ''}</span></div>`;
                })
                .join('')
            : `<div class="em-hint">${_t('quake.keineBeben')}</div>`
        }`;
    }
    return head + body + foot;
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
