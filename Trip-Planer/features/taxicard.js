// ─── TAXI-KARTE („Zeig dem Taxifahrer“) ──────────────────────────────────
// Vollbild-Dialog mit Ziel (Unterkunft einer Station oder Aktivität) in der
// Landessprache, darunter klein das Original. Die vom Nutzer eingetragene/korrigierte
// Adresse wird im Stations- bzw. Aktivitätsobjekt gespeichert (taxiAddr + taxiFor,
// normalisiert in normPlace/normAct), damit sie offline und im Backup verfügbar ist.
// Automatische Übersetzung (translate.googleapis) nur als Vorschlag, im AI-Cache gecacht.
(function () {
  'use strict';
  // Mit bekannter Adresse zeigt die Karte die Adresse (ein Name wie „Unterkunft in …“ hilft niemandem beim Fahren)
  const hotelSrc = (p) => `${p.hotelAddress || p.hotel}, ${clean(p.name)}`;
  const MAX_LEN = 300; // muss zu TAXI_MAX in app.js (normPlace/normAct) passen
  const PHRASE_DE = 'Bitte bringen Sie mich zu dieser Adresse.';
  const PHRASE_JA = 'この住所までお願いします。';
  const memCache = new Map();
  let cur = null; // { kind: 'place'|'act', id, src, lat, lng }
  let wakeLock = null,
    seq = 0;

  // Zielsprache: Reiseland bestimmt die Sprache; ohne Reiseland Japanisch (Japan-Reise).
  const targetLang = () =>
    typeof tripCountry === 'string' && tripCountry && tripLangCode ? tripLangCode : 'ja';
  const cacheKey = (lang, t) => 'tp_taxi_' + lang + '_' + hashText(t);

  function cachedTranslation(lang, text) {
    const k = cacheKey(lang, text);
    if (memCache.has(k)) return memCache.get(k);
    try {
      const c = localStorage.getItem(k);
      if (c) {
        memCache.set(k, c);
        return c;
      }
    } catch (e) {
      window.softErr?.(e);
    }
    return '';
  }
  // Gleiches Muster wie toGerman()/getActivePhrases() in app.js (translate.googleapis, gtx).
  async function translateTo(lang, text) {
    const t = String(text || '')
      .trim()
      .slice(0, MAX_LEN);
    if (!t) return '';
    const hit = cachedTranslation(lang, t);
    if (hit) return hit;
    if (navigator.onLine === false) return '';
    try {
      const res = await fetchWithTimeout(
        `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(lang)}&dt=t&q=${encodeURIComponent(t)}`,
        6000,
      );
      const d = await res.json();
      const out = (Array.isArray(d?.[0]) ? d[0] : [])
        .map((x) => (Array.isArray(x) ? String(x[0] ?? '') : ''))
        .join('')
        .trim()
        .slice(0, MAX_LEN);
      if (!out) return '';
      memCache.set(cacheKey(lang, t), out);
      aiCacheSet(cacheKey(lang, t), out);
      return out;
    } catch (e) {
      return '';
    }
  }

  function targetFor(kind, id) {
    if (kind === 'place') {
      const p = places.find((x) => x.id === id);
      if (!p || !p.hotel) return null;
      return {
        kind,
        id,
        obj: p,
        title: String(p.hotel),
        src: hotelSrc(p),
        lat: p.hotelLat,
        lng: p.hotelLng,
        sub: _t('taxicard.misc.unterkunftName', { name: clean(p.name) }),
      };
    }
    const a = acts.find((x) => x.id === id);
    if (!a) return null;
    const where = a.locLabel || a.topPlace;
    return {
      kind,
      id,
      obj: a,
      title: String(a.title),
      src: where ? `${a.title}, ${where}` : String(a.title),
      lat: a.lat,
      lng: a.lng,
      sub: _t('taxicard.taxiKarte.aktivitaetTopplace', { topPlace: a.topPlace }),
    };
  }

  // Aktuelle Station (gleiche Logik wie renderHome: erste Station, die noch nicht vorbei ist).
  function currentPlace() {
    if (!places.length) return null;
    if (typeof homeStationIndex === 'function') return places[homeStationIndex()];
    const today = todayISO();
    let idx = computedData.findIndex((c) => c && c.isoEnd > today);
    if (idx < 0 || idx >= places.length) idx = 0;
    return places[idx];
  }

  function ensureDialog() {
    let dlg = document.getElementById('modal-taxi');
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = 'modal-taxi';
    dlg.setAttribute('aria-labelledby', 'taxi-phrase-de');
    dlg.innerHTML = `
            <div class="taxi-top">
                <button type="button" class="taxi-close" aria-label="${_t('taxicard.taxiKarte.taxiKarteSchliessen')}">${ico('x', '✕')}</button>
            </div>
            <div class="taxi-card">
                <p class="taxi-phrase-local" id="taxi-phrase-local" lang="ja"></p>
                <p class="taxi-phrase-de" id="taxi-phrase-de">${esc(PHRASE_DE)}</p>
                <div class="taxi-dest" id="taxi-dest" lang="ja"></div>
                <div class="taxi-orig" id="taxi-orig"></div>
                <div class="taxi-status" id="taxi-status" role="status"></div>
            </div>
            <div class="taxi-tools">
                <p class="taxi-hint">${ico('sun', '☀️')}<span>${_t('taxicard.taxiKarte.tippBildschirmhelligkeitGanzHochdrehen')}</span> <span id="taxi-wake"></span></p>
                <button type="button" class="btn taxi-maps">${ico('map-trifold')} ${_t('taxicard.taxiKarte.inGoogleMapsOeffnen')}</button>
                <details class="taxi-edit">
                    <summary>${_t('taxicard.taxiKarte.adresseInLandesspracheEintragenKorrigieren')}</summary>
                    <div class="form-group">
                        <label for="taxi-input">${_t('taxicard.taxiKarte.adresseWirdGespeichertAuchOffline')}</label>
                        <textarea id="taxi-input" rows="3" maxlength="${MAX_LEN}" lang="ja"></textarea>
                    </div>
                    <div class="taxi-edit-btns">
                        <button type="button" class="btn-icon taxi-save">${ico('check')} ${_t('taxicard.taxiKarte.speichern')}</button>
                        <button type="button" class="btn-icon taxi-use">${ico('translate')} ${_t('taxicard.taxiKarte.vorschlagUebernehmen')}</button>
                        <button type="button" class="btn-icon taxi-clear">${ico('trash')} ${_t('taxicard.taxiKarte.entfernen')}</button>
                    </div>
                </details>
            </div>`;
    document.body.appendChild(dlg);
    dlg.querySelector('.taxi-close').addEventListener('click', () => dlg.close());
    dlg.querySelector('.taxi-maps').addEventListener('click', openMaps);
    dlg
      .querySelector('.taxi-save')
      .addEventListener('click', () => save(document.getElementById('taxi-input').value));
    dlg.querySelector('.taxi-clear').addEventListener('click', () => save(''));
    dlg.querySelector('.taxi-use').addEventListener('click', () => {
      const s = dlg.dataset.suggestion || '';
      if (!s) {
        showToast(_t('taxicard.taxiKarte.keinUebersetzungsvorschlagVerfuegbar'));
        return;
      }
      document.getElementById('taxi-input').value = s;
    });
    dlg.addEventListener('close', () => {
      cur = null;
      seq++;
      releaseWake();
    });
    return dlg;
  }

  async function requestWake() {
    const el = document.getElementById('taxi-wake');
    if (!('wakeLock' in navigator)) {
      if (el) el.textContent = '';
      return;
    }
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      if (el) el.textContent = _t('taxicard.taxiKarte.bildschirmBleibtAn');
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
      });
    } catch (e) {
      if (el) el.textContent = '';
    }
  }
  function releaseWake() {
    try {
      wakeLock?.release();
    } catch (e) {
      window.softErr?.(e);
    }
    wakeLock = null;
  }
  // Wake Lock wird beim Verlassen der Seite automatisch freigegeben – bei Rückkehr neu anfordern.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && cur && !wakeLock) requestWake();
  });

  function render() {
    if (!cur) return;
    const t = targetFor(cur.kind, cur.id);
    if (!t) {
      document.getElementById('modal-taxi')?.close();
      return;
    }
    cur = t;
    const dlg = ensureDialog(),
      lang = targetLang();
    const saved = String(t.obj.taxiAddr || '');
    const stale = saved && t.obj.taxiFor && t.obj.taxiFor !== t.src;
    const suggestion = cachedTranslation(lang, t.src);
    dlg.dataset.suggestion = suggestion;
    ['taxi-phrase-local', 'taxi-dest', 'taxi-input'].forEach((id) =>
      document.getElementById(id).setAttribute('lang', lang),
    );
    const phrase = lang === 'ja' ? PHRASE_JA : cachedTranslation(lang, PHRASE_DE) || '';
    const phEl = document.getElementById('taxi-phrase-local');
    phEl.textContent = phrase;
    phEl.hidden = !phrase;
    const main = saved || suggestion || t.title;
    const dest = document.getElementById('taxi-dest');
    dest.textContent = main;
    dest.classList.toggle('is-orig', !saved && !suggestion);
    document.getElementById('taxi-orig').textContent = `${t.src} · ${t.sub}`;
    const st = document.getElementById('taxi-status');
    st.textContent = stale
      ? _t('taxicard.taxiKarte.gespeicherteAdresseGehoertZuTaxifor', { taxiFor: t.obj.taxiFor })
      : saved
        ? _t('taxicard.taxiKarte.gespeicherteAdresse')
        : suggestion
          ? _t('taxicard.taxiKarte.automatischUebersetztVorschlagBitteGgf')
          : navigator.onLine === false
            ? _t('taxicard.taxiKarte.offlineNochKeineUebersetzungGespeichert')
            : _t('taxicard.taxiKarte.uebersetze');
    const inp = document.getElementById('taxi-input');
    if (document.activeElement !== inp) {
      inp.value = saved;
      inp.placeholder = suggestion || _t('taxicard.misc.adressePh');
    }
  }

  async function fetchMissing() {
    if (!cur) return;
    const my = ++seq,
      lang = targetLang(),
      src = cur.src;
    const jobs = [translateTo(lang, src)];
    if (lang !== 'ja') jobs.push(translateTo(lang, PHRASE_DE));
    await Promise.all(jobs);
    if (my !== seq || !cur) return;
    render();
    if (!cachedTranslation(lang, src) && !cur.obj.taxiAddr) {
      document.getElementById('taxi-status').textContent =
        navigator.onLine === false
          ? _t('taxicard.taxiKarte.offlineNochKeineUebersetzungGespeichert')
          : _t('taxicard.taxiKarte.uebersetzungNichtVerfuegbarAdresseGern');
    }
  }

  function save(val) {
    if (!cur) return;
    const v = String(val || '')
      .trim()
      .slice(0, MAX_LEN);
    const o = cur.obj;
    if (v) {
      o.taxiAddr = v;
      o.taxiFor = cur.src;
    } else {
      delete o.taxiAddr;
      delete o.taxiFor;
    }
    persist();
    haptic(10);
    showToast(
      v ? _t('taxicard.taxiKarte.adresseGespeichert') : _t('taxicard.taxiKarte.adresseEntfernt'),
    );
    document.getElementById('taxi-input').blur();
    render();
  }

  function openMaps() {
    if (!cur) return;
    const q =
      cur.lat != null &&
      cur.lng != null &&
      Number.isFinite(+cur.lat) &&
      Number.isFinite(+cur.lng) &&
      (cur.lat || cur.lng)
        ? `${+cur.lat},${+cur.lng}`
        : cur.obj.taxiAddr || `${cur.src} ${tripCountry || ''}`.trim();
    const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
    if (typeof openMapsLink === 'function') openMapsLink(url);
    else window.open(url, '_blank', 'noopener');
  }

  function open(kind, id) {
    const t = targetFor(kind, Number(id));
    if (!t) {
      showToast(
        kind === 'place'
          ? _t('taxicard.taxiKarte.nochKeineUnterkunftEingetragen')
          : _t('taxicard.taxiKarte.aktivitaetNichtGefunden'),
      );
      return;
    }
    cur = t;
    const dlg = ensureDialog();
    dlg.querySelector('.taxi-edit').open = false;
    document.getElementById('taxi-input').value = '';
    render();
    if (!dlg.open) dlg.showModal();
    haptic(10);
    requestWake();
    fetchMissing();
  }

  // Startseiten-Hook: „Zum Hotel“-Schnellzugriff in der Karte der aktuellen Station.
  function homeHook(container) {
    if (!container) return;
    container.querySelector('.taxi-home')?.remove();
    const p = currentPlace();
    if (!p || !p.hotel) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn-icon taxi-home';
    b.innerHTML = _t('taxicard.taxiKarte.icoTaxi', { ico: ico('taxi', '🚕') });
    b.setAttribute(
      'aria-label',
      _t('taxicard.taxiKarte.taxiKarteZumHotelHotel', { hotel: p.hotel }),
    );
    b.addEventListener('click', () => open('place', p.id));
    (container.querySelector('.home-next-btns') || container).appendChild(b);
  }

  // Taxi-Karten offline bereit machen: solange Netz da ist, die Adressen aller Unterkünfte (und den
  // Satz „Bitte bringen Sie mich …“) vorab übersetzen. Sonst stünde im Funkloch nur der lateinische
  // Hotelname auf der Karte, den der Fahrer nicht lesen kann.
  let lastPrefetch = 0;
  async function prefetch() {
    if (navigator.onLine === false || Date.now() - lastPrefetch < 10 * 60000) return;
    if (typeof places === 'undefined' || !Array.isArray(places)) return;
    lastPrefetch = Date.now();
    const lang = targetLang();
    if (lang !== 'ja') await translateTo(lang, PHRASE_DE);
    for (const p of places) {
      if (!p || !p.hotel || p.taxiAddr) continue;
      const src = hotelSrc(p);
      if (cachedTranslation(lang, src)) continue;
      await translateTo(lang, src);
      await new Promise((r) => setTimeout(r, 300)); // freundlich zum Übersetzungsdienst
    }
  }
  setTimeout(prefetch, 6000);
  window.addEventListener('online', () => {
    lastPrefetch = 0;
    prefetch();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') prefetch();
  });

  window.taxiCard = {
    openPlace: (id) => open('place', id),
    openAct: (id) => open('act', id),
    homeHook,
    prefetch: () => {
      lastPrefetch = 0;
      return prefetch();
    },
    ready: (p) => !!(p && p.hotel && (p.taxiAddr || cachedTranslation(targetLang(), hotelSrc(p)))),
  };
  // app.js rendert die Startseite schon vor dem Laden dieses Skripts – einmal nachziehen.
  homeHook(document.getElementById('homeNext'));
})();
