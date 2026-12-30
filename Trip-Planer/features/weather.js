// ─── WETTER PRO STATION (Open-Meteo) ────────────────────────────────────
// Kompakte Wetterkarte auf der Startseite (aktuelle/nächste Station) und Tageswetter
// in den Reisetag-Karten des Tagesplans. Open-Meteo ist kostenlos und ohne Key.
// Ergebnisse landen in einem eigenen localStorage-Cache (3 h frisch, offline auch älter) –
// reiner Cache, gehört nicht ins Backup. Nutzt die globalen Helfer/State aus app.js
// (places, computedData, tripCountry, esc, clean, nominatimFetch, fetchWithTimeout …).
(function () {
  'use strict';
  const CACHE_KEY = 'tp_weather_cache';
  const TTL_MS = 3 * 60 * 60 * 1000;
  const GEO_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  const FORECAST_DAYS = 16; // Open-Meteo-Maximum: heute + 15 Tage
  const HOME_DAYS = 5;
  const RAIN_PCT = 60;
  const MAX_ENTRIES = 24;
  const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

  // WMO-Wettercode → Phosphor-Icon, Ersatz-Emoji, Text
  function wxInfo(code) {
    const c = Number(code);
    if (c === 0) return ['sun', '☀️', _t('weather.wx.sonnig')];
    if (c === 1) return ['cloud-sun', '🌤️', _t('weather.wetterProStation.ueberwiegendSonnig')];
    if (c === 2) return ['cloud-sun', '⛅', _t('weather.wetterProStation.teilsBewoelkt')];
    if (c === 3) return ['cloud', '☁️', _t('weather.wx.bedeckt')];
    if (c === 45 || c === 48) return ['cloud-fog', '🌫️', _t('weather.wx.nebel')];
    if (c >= 51 && c <= 57) return ['cloud-rain', '🌦️', _t('weather.wx.nieselregen')];
    if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82))
      return ['cloud-rain', '🌧️', _t('weather.wx.regen')];
    if ((c >= 71 && c <= 77) || c === 85 || c === 86)
      return ['cloud-snow', '❄️', _t('weather.wx.schnee')];
    if (c >= 95 && c <= 99) return ['cloud-lightning', '⛈️', _t('weather.wx.gewitter')];
    return ['thermometer', '🌡️', _t('weather.wetterProStation.wetter')];
  }

  // ── Cache (defensiv normalisiert: nur Zahlen/ISO-Daten übernehmen) ──
  const num = (v, lo, hi) => {
    const n = Number(v);
    return v !== null && v !== '' && Number.isFinite(n) && n >= lo && n <= hi ? n : null;
  };
  function normDay(d) {
    if (!isObj(d) || typeof d.d !== 'string' || !ISO_RE.test(d.d)) return null;
    return {
      d: d.d,
      code: num(d.code, 0, 99),
      tmin: num(d.tmin, -90, 70),
      tmax: num(d.tmax, -90, 70),
      pop: num(d.pop, 0, 100),
    };
  }
  const HOUR_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
  function normHour(h) {
    if (!isObj(h) || typeof h.h !== 'string' || !HOUR_RE.test(h.h)) return null;
    return { h: h.h, code: num(h.code, 0, 99), t: num(h.t, -90, 70), pop: num(h.pop, 0, 100) };
  }
  function loadCache() {
    const raw = readJsonKey(CACHE_KEY, isObj, {});
    const out = { geo: {}, fc: {} };
    if (isObj(raw.geo))
      Object.keys(raw.geo)
        .slice(0, MAX_ENTRIES * 2)
        .forEach((k) => {
          const g = raw.geo[k];
          if (!isObj(g)) return;
          const lat = num(g.lat, -90, 90),
            lng = num(g.lng, -180, 180),
            t = num(g.t, 0, 1e15);
          if (lat !== null && lng !== null && t !== null)
            out.geo[String(k).slice(0, 120)] = { lat, lng, t };
        });
    if (isObj(raw.fc))
      Object.keys(raw.fc)
        .slice(0, MAX_ENTRIES * 2)
        .forEach((k) => {
          const f = raw.fc[k];
          if (!isObj(f) || !Array.isArray(f.days)) return;
          const t = num(f.t, 0, 1e15);
          const days = f.days.slice(0, 20).map(normDay).filter(Boolean);
          const hours = Array.isArray(f.hours)
            ? f.hours.slice(0, 48).map(normHour).filter(Boolean)
            : [];
          const tz = typeof f.tz === 'string' ? f.tz.slice(0, 60) : '';
          if (t !== null && days.length) out.fc[String(k).slice(0, 40)] = { t, days, hours, tz };
        });
    return out;
  }
  function prune(map) {
    const keys = Object.keys(map).sort((a, b) => map[b].t - map[a].t);
    keys.slice(MAX_ENTRIES).forEach((k) => delete map[k]);
  }
  function saveCache(c) {
    prune(c.geo);
    prune(c.fc);
    writeJson(CACHE_KEY, c);
  }

  // ── Koordinaten einer Station: aus dem Place-Objekt, sonst per Nominatim (gecacht) ──
  const geoKey = (p) => (clean(p.name).trim() + '|' + (tripCountry || '')).toLowerCase();
  const hasCoords = (p) =>
    typeof p.lat === 'number' &&
    typeof p.lng === 'number' &&
    (p.lat !== 0 || p.lng !== 0) &&
    Math.abs(p.lat) <= 90 &&
    Math.abs(p.lng) <= 180;
  function cachedCoords(p) {
    if (hasCoords(p)) return { lat: p.lat, lng: p.lng };
    return loadCache().geo[geoKey(p)] || null;
  }
  const geoInflight = {};
  async function resolveCoords(p) {
    const known = cachedCoords(p);
    if (known && (hasCoords(p) || Date.now() - known.t < GEO_TTL_MS)) return known;
    const key = geoKey(p),
      name = clean(p.name).trim();
    if (!name || !navigator.onLine) return known;
    if (!geoInflight[key])
      geoInflight[key] = (async () => {
        try {
          const q = [name, tripCountry].filter(Boolean).join(', ');
          const r = await nominatimFetch(
            `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&limit=1`,
          );
          const d = await r.json();
          const lat = Array.isArray(d) && d[0] ? num(parseFloat(d[0].lat), -90, 90) : null;
          const lng = Array.isArray(d) && d[0] ? num(parseFloat(d[0].lon), -180, 180) : null;
          if (lat === null || lng === null) return null;
          const c = loadCache();
          c.geo[key] = { lat, lng, t: Date.now() };
          saveCache(c);
          return c.geo[key];
        } catch (e) {
          return null;
        } finally {
          delete geoInflight[key];
        }
      })();
    return (await geoInflight[key]) || known;
  }

  // ── Vorhersage holen (pro gerundeter Koordinate gecacht) ──
  const fcKey = (g) => `${g.lat.toFixed(2)},${g.lng.toFixed(2)}`;
  const fcInflight = {};
  let warned = false;
  async function fetchForecast(g) {
    const key = fcKey(g);
    const cached = loadCache().fc[key];
    if (cached && Date.now() - cached.t < TTL_MS && cached.hours && cached.hours.length)
      return cached;
    if (!navigator.onLine) return cached || null;
    if (!fcInflight[key])
      fcInflight[key] = (async () => {
        try {
          const url =
            `https://api.open-meteo.com/v1/forecast?latitude=${g.lat.toFixed(4)}&longitude=${g.lng.toFixed(4)}` +
            `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
            `&hourly=temperature_2m,precipitation_probability,weather_code&timezone=auto&forecast_days=${FORECAST_DAYS}`;
          const r = await fetchWithTimeout(url, 10000);
          if (!r.ok) throw new Error('http ' + r.status);
          const j = await r.json();
          const dl = isObj(j) && isObj(j.daily) ? j.daily : {};
          const times = Array.isArray(dl.time) ? dl.time : [];
          const at = (arr, i) => (Array.isArray(arr) ? arr[i] : null);
          const days = times
            .slice(0, 20)
            .map((d, i) =>
              normDay({
                d,
                code: at(dl.weather_code, i),
                tmin: at(dl.temperature_2m_min, i),
                tmax: at(dl.temperature_2m_max, i),
                pop: at(dl.precipitation_probability_max, i),
              }),
            )
            .filter(Boolean);
          if (!days.length) throw new Error('leere Vorhersage');
          // Stündlich nur heute und morgen (Ortszeit der Station) – hält den Cache klein.
          const hl = isObj(j.hourly) ? j.hourly : {};
          const hours = (Array.isArray(hl.time) ? hl.time : [])
            .slice(0, 48)
            .map((h, i) =>
              normHour({
                h,
                code: at(hl.weather_code, i),
                t: at(hl.temperature_2m, i),
                pop: at(hl.precipitation_probability, i),
              }),
            )
            .filter(Boolean);
          const c = loadCache();
          const tz = typeof j.timezone === 'string' ? j.timezone.slice(0, 60) : '';
          c.fc[key] = { t: Date.now(), days, hours, tz };
          saveCache(c);
          warned = false;
          return c.fc[key];
        } catch (e) {
          if (!warned) {
            warned = true;
            console.warn('Wetter: Vorhersage nicht ladbar', e?.message || e);
          }
          return null;
        } finally {
          delete fcInflight[key];
        }
      })();
    return (await fcInflight[key]) || cached || null;
  }
  // Synchron aus dem Cache (für sofortiges Rendern), unabhängig vom Alter.
  function cachedForecast(p) {
    const g = cachedCoords(p);
    return g ? loadCache().fc[fcKey(g)] || null : null;
  }
  const isFresh = (f) => !!f && Date.now() - f.t < TTL_MS;

  // ── Hilfen für Daten/Darstellung ──
  const dayDiff = (iso) => Math.round((parseISODate(iso) - parseISODate(todayISO())) / 864e5);
  const fmtT = (v) => (v === null ? '–' : `${Math.round(v)}°`);
  const fmtWd = (iso) =>
    parseISODate(iso).toLocaleDateString(uiLocale(), { weekday: 'short' }).replace('.', '');
  const isSnow = (d) => !!d && ((d.code >= 71 && d.code <= 77) || d.code === 85 || d.code === 86);
  const isRain = (d) => d && d.pop !== null && d.pop >= RAIN_PCT;
  function standHtml(f) {
    if (!f) return '';
    const t = new Date(f.t);
    const hm = t.toLocaleTimeString(uiLocale(), { hour: '2-digit', minute: '2-digit' });
    const day =
      localISO(t) === todayISO()
        ? ''
        : t.toLocaleDateString(uiLocale(), { day: '2-digit', month: '2-digit' }) + ' ';
    return `${_t('weather.misc.stand', { t: esc(day + hm) })}${!navigator.onLine ? _t('rest2.modB.offline') : !isFresh(f) ? _t('weather.misc.veraltet') : ''}`;
  }
  const rainHint = (txt, snow) =>
    `<div class="wx-rain-hint" role="note">${snow ? ico('snowflake', '❄️') : ico('umbrella', '☔')}<span>${esc(txt)}</span></div>`;

  // Station für einen Reisetag: zuerst nach Stadtname, sonst nach Datum.
  function placeFor(city, iso) {
    const i = places.findIndex((p) => clean(p.name) === city);
    if (i >= 0) return places[i];
    const j = computedData.findIndex((c) => c && c.isoStart <= iso && iso < c.isoEnd);
    return j >= 0 ? places[j] : places[places.length - 1] || null;
  }
  // Aktuelle/nächste Station – gleiche Logik wie die „Als Nächstes“-Karte in renderHome().
  function homeStation() {
    if (!places.length) return null;
    const today = todayISO();
    let idx = computedData.findIndex((c) => c && c.isoEnd > today);
    if (idx < 0 || idx >= places.length) idx = 0;
    const cd = computedData[idx];
    return cd ? { p: places[idx], idx, cd } : null;
  }

  // ── Startseite ──
  // Farbiges Symbol (features/wxicons.js); Schnee/Gewitter/Unbekannt als graues Phosphor-Symbol.
  function wxIcon(code, night) {
    const [icon, fb] = wxInfo(code);
    const key =
      icon === 'sun'
        ? night
          ? 'moon'
          : 'sun'
        : icon === 'cloud-sun'
          ? night
            ? 'cloud'
            : 'cloud-sun'
          : icon === 'cloud'
            ? 'cloud'
            : icon === 'cloud-fog'
              ? 'fog'
              : icon === 'cloud-rain'
                ? 'rain'
                : '';
    const svg = key && window.wxSvg ? window.wxSvg(key) : '';
    return svg
      ? `<span class="wx-svg">${svg}</span>`
      : `<span class="wx-svg wx-glyph">${ico(icon, fb)}</span>`;
  }
  const fmtPop = (v) => (v === null ? '–' : `${Math.round(v)} %`);
  const hourOf = (h) => parseInt(h.slice(11, 13), 10);
  const isNight = (h) => {
    const x = hourOf(h);
    return x < 6 || x >= 20;
  };
  let homeSel = null; // gewählte Stunde (ISO) im Streifen; null = jetzt
  let homeScroll = null; // { stamp: 'JJJJ-MM-TT H', left } – vom Nutzer gescrollte Position

  function renderHomeCard() {
    const box = document.getElementById('homeWeather');
    if (!box) return;
    const st = homeStation();
    if (!st) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    const today = todayISO();
    const from = st.cd.isoStart > today ? st.cd.isoStart : today;
    const name = esc(clean(st.p.name));
    const lead = dayDiff(from);
    // Tagesspanne aus der Tagesvorhersage: „Heute 2° bis 9°“ (leise in der Fußzeile)
    const todayRange = (fc, iso) => {
      const d = fc && fc.days.find((x) => x.d === iso);
      return d && d.tmin != null && d.tmax != null
        ? ` ${_t('weather.wetterProStation.heute')} ${_t('weather.misc.minBisMax', { min: `<b>${fmtT(d.tmin)}</b>`, max: `<b>${fmtT(d.tmax)}</b>` })}`
        : '';
    };
    const note = (txt) =>
      `<div class="wx-top"><span class="wx-place">${ico('cloud-sun', '⛅')} ${_t('weather.wetterProStation.wetterName', { name })}</span></div><div class="wx-note">${txt}</div>`;
    if (lead >= FORECAST_DAYS) {
      box.innerHTML = note(
        _t('weather.wetterProStation.vorhersageAbForecastDaysTage', {
          FORECAST_DAYS,
          p: lead - FORECAST_DAYS + 1,
          p2:
            lead - FORECAST_DAYS + 1 === 1
              ? _t('weather.wetterProStation.tag')
              : _t('weather.wetterProStation.tage'),
        }),
      );
      return;
    }
    const f = cachedForecast(st.p);
    const hours =
      lead === 0 && f && f.hours ? f.hours.filter((h) => h.h.slice(0, 10) === today) : [];
    if (hours.length >= 12) {
      // Stunden-Streifen für heute: aktuelle Stunde rot markiert, Antippen zeigt die Stunde oben.
      const nowH = new Date().getHours();
      let cur = hours.findIndex((h) => hourOf(h.h) === nowH);
      if (cur < 0) cur = 0;
      let sel = homeSel ? hours.findIndex((h) => h.h === homeSel) : -1;
      if (sel < 0) sel = cur;
      const hs = hours[sel];
      const label =
        sel === cur
          ? _t('weather.wetterProStation.jetztHUhr', { h: hourOf(hs.h) })
          : _t('weather.wetterProStation.hUhr', { h: hourOf(hs.h) });
      box.innerHTML = `<div class="wx-top">
                    <span class="wx-big">${fmtT(hs.t)}</span>
                    <span class="wx-now">${wxIcon(hs.code, isNight(hs.h))}<b>${esc(label)}</b></span>
                    <span class="wx-rain">${_t('weather.wetterProStation.regenPop', { pop: fmtPop(hs.pop) })}</span>
                </div>
                <div class="wx-strip" role="list" aria-label="${_t('weather.wetterProStation.wetterHeuteInNameStuendlich', { name })}">${hours
                  .map((h, i) => {
                    const [, , txt] = wxInfo(h.code);
                    return `<button type="button" role="listitem" class="wx-h${i === cur ? ' is-now' : ''}${i === sel ? ' is-sel' : ''}" data-h="${esc(h.h)}" aria-label="${_t('weather.wetterProStation.hUhrTxtTRegen', { h: hourOf(h.h), txt: esc(txt), t: fmtT(h.t), pop: fmtPop(h.pop) })}">
                        <span class="wx-h-lbl">${hourOf(h.h)}</span>${wxIcon(h.code, isNight(h.h))}<b>${fmtT(h.t)}</b><small>${fmtPop(h.pop)}</small></button>`;
                  })
                  .join('')}</div>
                <div class="wx-foot">${name}${todayRange(f, today)} · ${standHtml(f)}</div>`;
      const strip = box.querySelector('.wx-strip');
      strip.addEventListener('click', (e) => {
        const b = e.target.closest('.wx-h');
        if (!b) return;
        homeSel = b.dataset.h === hours[cur].h ? null : b.dataset.h;
        const left = strip.scrollLeft;
        renderHomeCard();
        const s2 = box.querySelector('.wx-strip');
        if (s2) s2.scrollLeft = left;
      });
      // Startposition: aktuelle Stunde (mit zwei Stunden davor). Hat der Nutzer selbst gescrollt, bleibt
      // seine Position über Neuzeichnungen (Aktualisieren, Sprachwechsel) erhalten – bis zur nächsten Stunde.
      const stamp = `${today} ${nowH}`;
      const place = () => {
        if (homeScroll && homeScroll.stamp === stamp) strip.scrollLeft = homeScroll.left;
        else {
          const el = strip.children[Math.max(0, cur - 2)];
          if (el) strip.scrollLeft = el.offsetLeft - strip.firstElementChild.offsetLeft;
        }
      };
      // Unsichtbar (andere Ansicht aktiv) hat der Streifen keine Breite – dann beim Sichtbarwerden setzen.
      if (strip.clientWidth) requestAnimationFrame(place);
      else if (typeof IntersectionObserver === 'function') {
        const io = new IntersectionObserver((ents) => {
          if (ents.some((x) => x.isIntersecting)) {
            io.disconnect();
            place();
          }
        });
        io.observe(strip);
      }
      // Nur echtes Scrollen des Nutzers merken – Einrasten (scroll-snap) und Layout lösen auch „scroll“ aus.
      let byUser = false;
      for (const ev of ['pointerdown', 'touchstart', 'wheel', 'keydown'])
        strip.addEventListener(ev, () => (byUser = true), { passive: true });
      strip.addEventListener(
        'scroll',
        () => {
          if (byUser && strip.clientWidth) homeScroll = { stamp, left: strip.scrollLeft };
        },
        { passive: true },
      );
    } else {
      // Vor der Ankunft: Tage ab Ankunft bis Abreise im gleichen Kachel-Stil.
      const days = f ? f.days.filter((d) => d.d >= from && d.d <= st.cd.isoEnd).slice(0, 7) : [];
      if (!days.length) {
        box.innerHTML = note(
          !navigator.onLine
            ? _t('weather.wetterProStation.offlineNochKeineWetterdatenGespeichert')
            : _t('weather.wetterProStation.wetterWirdGeladen'),
        );
      } else {
        const rainy = days.filter(isRain);
        box.innerHTML =
          `<div class="wx-top"><span class="wx-place">${_t('weather.wetterProStation.wetterName', { name })}</span><span class="wx-meta">${standHtml(f)}</span></div>
                    <div class="wx-strip wx-days-strip" role="list">${days
                      .map((d) => {
                        const [, , txt] = wxInfo(d.code);
                        const lbl = d.d === today ? _t('weather.misc.heuteGross') : fmtWd(d.d);
                        return `<div role="listitem" class="wx-h${d.d === today ? ' is-now' : ''}" aria-label="${_t('weather.wetterProStation.lblTxtTmaxBisTmin', { lbl: esc(lbl), txt: esc(txt), tmax: fmtT(d.tmax), tmin: fmtT(d.tmin), pop: fmtPop(d.pop) })}">
                            <span class="wx-h-lbl">${esc(lbl)}</span>${wxIcon(d.code, false)}<b>${fmtT(d.tmax)}</b><small>${fmtPop(d.pop)}</small></div>`;
                      })
                      .join('')}</div>` +
          (rainy.length
            ? rainHint(
                _t(
                  rainy.every(isSnow)
                    ? 'weather.wetterProStation.schneetagPJoin'
                    : rainy.some(isSnow)
                      ? 'weather.wetterProStation.regenUndSchneeJoin'
                      : 'weather.wetterProStation.regentagPJoinIndoorAktivitaeten',
                  {
                    p: rainy.length > 1 ? _t('app.plural.e') : '',
                    join: rainy
                      .map((d) => (d.d === today ? _t('weather.misc.heute') : fmtWd(d.d)))
                      .join(', '),
                  },
                ),
                rainy.every(isSnow),
              )
            : '');
      }
    }
    if (!isFresh(f) || (lead === 0 && !(f.hours && f.hours.length))) loadFor(st.p);
  }

  // ── Tagesplan: Wetterzeile in jede Reisetag-Karte ──
  function renderDayPlanCards(root) {
    const list = root || document.getElementById('dayPlanList');
    if (!list) return;
    const need = new Set();
    list.querySelectorAll('.dayplan-card[data-wx-day]').forEach((card) => {
      const iso = card.dataset.wxDay;
      if (!ISO_RE.test(iso)) return;
      let box = card.querySelector('.wx-dayplan');
      if (!box) {
        box = document.createElement('div');
        box.className = 'wx-dayplan';
        card.querySelector('.dayplan-header')?.after(box);
      }
      const lead = dayDiff(iso);
      if (lead < 0) {
        box.remove();
        return;
      }
      if (lead >= FORECAST_DAYS) {
        box.innerHTML = `<div class="wx-note">${ico('cloud-sun', '⛅')} ${_t('weather.wetterProStation.vorhersageAbForecastDaysTage2', { FORECAST_DAYS })}</div>`;
        return;
      }
      const p = placeFor(card.dataset.wxCity || '', iso);
      if (!p) {
        box.remove();
        return;
      }
      const f = cachedForecast(p);
      const d = f && f.days.find((x) => x.d === iso);
      if (!d) {
        box.innerHTML = `<div class="wx-note">${!navigator.onLine ? _t('weather.wetterProStation.offlineKeinWetterGespeichert') : _t('weather.wetterProStation.wetterWirdGeladen')}</div>`;
      } else {
        const [, , label] = wxInfo(d.code);
        box.innerHTML = `<div class="wx-line">
                        <span class="wx-ico" aria-hidden="true">${wxIcon(d.code, false)}</span>
                        <span class="wx-line-txt"><b>${esc(label)}</b> · ${fmtT(d.tmax)} / ${fmtT(d.tmin)}</span>
                        <span class="wx-pop">${ico('drop', '💧')}${d.pop === null ? '–' : esc(String(Math.round(d.pop))) + ' %'}</span>
                    </div>${isRain(d) ? rainHint(_t(isSnow(d) ? 'weather.wetterProStation.schneetag' : 'weather.wetterProStation.regentagIndoorAktivitaetenEinplanen'), isSnow(d)) : ''}`;
      }
      if (!isFresh(f)) need.add(p);
    });
    need.forEach(loadFor);
  }

  // Lädt Koordinaten + Vorhersage im Hintergrund und rendert danach neu.
  const loading = new Set();
  async function loadFor(p) {
    const k = geoKey(p);
    if (loading.has(k) || !navigator.onLine) return;
    loading.add(k);
    try {
      const g = await resolveCoords(p);
      if (!g) return;
      const before = loadCache().fc[fcKey(g)]?.t;
      const f = await fetchForecast(g);
      if (f && f.t !== before) {
        renderHomeCard();
        renderDayPlanCards();
      }
    } finally {
      loading.delete(k);
    }
  }

  function refresh() {
    try {
      renderHomeCard();
      renderDayPlanCards();
    } catch (e) {
      console.warn('Wetter: Render fehlgeschlagen', e);
    }
  }
  // Zeitzone aus der nächsten gemerkten Vorhersage im Umkreis von 60 km (features/daycheck.js), sonst ''
  function zoneAt(p) {
    let best = '',
      min = 60;
    for (const [k, f] of Object.entries(loadCache().fc)) {
      const [lat, lng] = k.split(',').map(Number);
      const km = f.tz ? distanceKm(p.lat, p.lng, lat, lng) : Infinity;
      if (km < min) [min, best] = [km, f.tz];
    }
    return best;
  }
  // Temperatur jetzt an einer Station (Name wie im Tagebuch), nur für heute; sonst null
  function tempFor(name, iso) {
    if (iso !== todayISO()) return null;
    const key = clean(String(name || '').replace(/ \((Ankunft|Abreise)\)$/, ''));
    const p = places.find((x) => clean(x.name) === key);
    const f = p && cachedForecast(p);
    if (!f) return null;
    const now = new Date();
    const h = (f.hours || []).find(
      (x) => x.h.slice(0, 13) === `${iso}T${String(now.getHours()).padStart(2, '0')}`,
    );
    const v = h && Number.isFinite(h.t) ? h.t : f.days.find((d) => d.d === iso)?.tmax;
    return Number.isFinite(v) ? Math.round(v) : null;
  }
  window.weatherFeature = {
    renderHome: renderHomeCard,
    renderDayPlan: renderDayPlanCards,
    zoneAt,
    tempFor,
    refresh,
  };
  window.addEventListener('online', refresh);
  window.addEventListener('offline', refresh);
  // app.js hat beim ersten Rendern evtl. noch keinen Hook gefunden (Skript-Reihenfolge).
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', refresh, { once: true });
  else refresh();
})();
