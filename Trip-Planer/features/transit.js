// ─── ZUGVERBINDUNGEN ZWISCHEN STATIONEN ─────────────────────────────────
// „Weiter nach …“ in der Stationsliste und im Tagesplan am Tag des Stationswechsels:
// Luftlinie, grob geschätzte Fahrzeit (Heuristik, klar als „ca.“ markiert), Links zu
// Google Maps (ÖPNV) und zu den japanischen Fahrplanauskünften sowie optional die
// tatsächlich gebuchte Verbindung. Die liegt – wie das Transportmittel – im
// transit-Feld der ZIELstation (normTransit in app.js normalisiert sie beim Laden).
(() => {
  // Ungefähre Lage der Shinkansen-Bahnhöfe (Tokaido/Sanyo/Kyushu/Tohoku/Joetsu/Hokuriku/Hokkaido).
  const SHINKANSEN = [
    [35.681, 139.767],
    [35.628, 139.739],
    [35.507, 139.617],
    [35.906, 139.624],
    [35.256, 139.155],
    [35.104, 139.078],
    [35.126, 138.911],
    [34.972, 138.389],
    [34.704, 137.735],
    [34.763, 137.382],
    [35.171, 136.882],
    [35.316, 136.686],
    [35.315, 136.29],
    [34.986, 135.759],
    [34.733, 135.5],
    [34.706, 135.196],
    [34.827, 134.691],
    [34.666, 133.918],
    [34.489, 133.362],
    [34.398, 132.475],
    [34.094, 131.396],
    [33.886, 130.882],
    [33.59, 130.421],
    [32.79, 130.689],
    [31.584, 130.541],
    [32.752, 129.87],
    [36.559, 139.898],
    [37.398, 140.388],
    [37.754, 140.459],
    [38.26, 140.882],
    [38.248, 140.328],
    [39.701, 141.136],
    [39.717, 140.129],
    [40.827, 140.694],
    [41.905, 140.649],
    [36.322, 139.013],
    [37.912, 139.062],
    [36.343, 138.635],
    [36.643, 138.189],
    [36.701, 137.213],
    [36.578, 136.648],
    [36.062, 136.223],
    [35.645, 136.075],
  ];
  const SERVED_KM = 25; // so nah am Shinkansen-Bahnhof gilt ein Ort als „angebunden“
  const openLegs = new Set(); // aufgeklappte Etappen überstehen das Neu-Rendern der Liste

  const hasGeo = (lat, lng) =>
    typeof lat === 'number' && typeof lng === 'number' && (lat !== 0 || lng !== 0);
  // Hotel → Hotel, wenn Koordinaten da sind, sonst Stationsmittelpunkt; ohne Koordinaten nur der Name.
  function endpoint(p) {
    if (hasGeo(p.hotelLat, p.hotelLng)) return { lat: p.hotelLat, lng: p.hotelLng, hotel: true };
    if (hasGeo(p.lat, p.lng)) return { lat: p.lat, lng: p.lng, hotel: false };
    return null;
  }
  function nearestShinkansen(pt) {
    let best = null,
      bestD = Infinity;
    SHINKANSEN.forEach(([lat, lng]) => {
      const d = distanceKm(pt.lat, pt.lng, lat, lng);
      if (d < bestD) {
        bestD = d;
        best = { lat, lng };
      }
    });
    return { st: best, d: bestD };
  }
  const shinMin = (km) => ((km * 1.25) / 220) * 60 + 20;
  const regMin = (km) => ((km * 1.25) / 70) * 60;
  const isJapan = (pt) => pt.lat > 24 && pt.lat < 46 && pt.lng > 122 && pt.lng < 146;

  // Heuristik: beide Enden nahe am Netz → Shinkansen; ein Ende abseits → Zubringer per
  // Regionalzug + Shinkansen dazwischen (wenn das kürzer wirkt als komplett Regionalzug).
  function estimate(a, b, km) {
    if (km < 40) return { min: regMin(km), mode: 'Zug' };
    const na = nearestShinkansen(a),
      nb = nearestShinkansen(b);
    const accA = na.d > SERVED_KM ? na.d : 0,
      accB = nb.d > SERVED_KM ? nb.d : 0;
    const mid = distanceKm(na.st.lat, na.st.lng, nb.st.lat, nb.st.lng);
    if (!accA && !accB && mid >= 40) return { min: shinMin(km), mode: 'Zug' };
    if (mid >= 80) {
      const mixed = regMin(accA) + regMin(accB) + shinMin(mid);
      if (mixed < regMin(km)) return { min: mixed, mode: 'Zug' };
    }
    return { min: regMin(km), mode: 'Zug' };
  }
  // Strecke und Dauer je Verkehrsmittel. f = Faktor Luftlinie → tatsächliche Strecke, kmh = Reisetempo
  // unterwegs, fix = feste Zeit in Minuten (Flughafen, Einsteigen …). Alles grobe Richtwerte.
  const MODES = {
    Flug: {
      f: 1.0,
      kmh: 750,
      fix: 180,
      get note() {
        return _t('transit.zugverbindungenZwischenStationen.inklCa3StdFuer');
      },
      gm: 'transit',
    },
    Zug: { f: 1.25, kmh: 90, fix: 10, gm: 'transit' },
    Bus: { f: 1.3, kmh: 60, fix: 15, gm: 'transit' },
    Mietwagen: { f: 1.3, kmh: 75, fix: 10, gm: 'driving' },
    Fähre: { f: 1.15, kmh: 30, fix: 45, gm: 'transit' },
    'Zu Fuß': { f: 1.25, kmh: 5, fix: 0, gm: 'walking' },
  };
  // Wird für eine Etappe ein Transportmittel gewählt, bestimmt es Strecke und Dauer; ohne Auswahl
  // gilt wie bisher die Bahn-Heuristik.
  function estimateFor(label, a, b, km) {
    const m = MODES[label];
    if (!m) return null;
    let min,
      dist = km * m.f,
      mode = label;
    if (label === 'Zug' && isJapan(a) && isJapan(b)) {
      min = estimate(a, b, km).min; // Japan: Schnellzug-Netz berücksichtigt, im Text trotzdem einfach „Zug“
    } else if (label === 'Flug') {
      // Sehr kurze Strecken: Flughafen-Aufwand bleibt, die Flugzeit ist aber mindestens 30 Min.
      min = Math.max(30, (km / m.kmh) * 60 + 15) + m.fix;
    } else {
      min = (dist / m.kmh) * 60 + m.fix;
    }
    return { min, mode, dist, note: m.note || '', gm: m.gm };
  }
  function fmtDuration(min) {
    const m = Math.max(5, Math.round(min / 5) * 5),
      h = Math.floor(m / 60),
      r = m % 60;
    return h
      ? _t('transit.misc.stunden', { h }) + (r ? ' ' + _t('transit.misc.minuten', { m: r }) : '')
      : _t('transit.misc.minuten', { m: r });
  }
  const fmtKm = (km) => `${fmtDec(km, km < 10 ? 1 : 0)} km`;

  // ─── Echte Straßenroute (OSRM, OpenStreetMap) ─────────────────────────
  // Für Mietwagen, Bus und Fußwege fragt die App einmal pro Etappe einen freien Routendienst
  // nach Straßen-km und Fahrzeit und merkt sich das Ergebnis (auch offline sichtbar). Ohne Netz
  // oder ohne Antwort bleibt die Schätzung aus der Luftlinie.
  const ROAD_KEY = 'tp_road_routes';
  const ROAD_PROFILE = { Mietwagen: 'car', Bus: 'car', 'Zu Fuß': 'foot' };
  const ROAD_URL = {
    car: 'https://router.project-osrm.org/route/v1/driving/',
    foot: 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/',
  };
  const roadPending = new Set(),
    roadFailed = new Set();
  let roadCache = null,
    roadTimer = 0;
  function roadStore() {
    if (!roadCache) {
      try {
        roadCache = JSON.parse(localStorage.getItem(ROAD_KEY) || '{}') || {};
      } catch (e) {
        roadCache = {};
      }
    }
    return roadCache;
  }
  const roadKey = (profile, a, b) =>
    `${profile}:${a.lat.toFixed(4)},${a.lng.toFixed(4)};${b.lat.toFixed(4)},${b.lng.toFixed(4)}`;
  function rerenderSoon() {
    clearTimeout(roadTimer);
    roadTimer = setTimeout(() => {
      try {
        if (typeof renderPlaces === 'function') renderPlaces();
      } catch (e) {
        window.softErr?.(e);
      }
      try {
        if (typeof renderDayPlan === 'function') renderDayPlan();
      } catch (e) {
        window.softErr?.(e);
      }
    }, 300);
  }
  async function fetchRoad(profile, a, b, key) {
    roadPending.add(key);
    try {
      const ctl = new AbortController(),
        tm = setTimeout(() => ctl.abort(), 12000);
      const r = await fetch(
        `${ROAD_URL[profile]}${a.lng},${a.lat};${b.lng},${b.lat}?overview=false`,
        { signal: ctl.signal },
      );
      clearTimeout(tm);
      const d = await r.json();
      const route = d && d.code === 'Ok' && d.routes && d.routes[0];
      if (!route || !(route.distance > 0))
        throw new Error(_t('transit.zugverbindungenZwischenStationen.keineRoute'));
      const store = roadStore();
      store[key] = { km: route.distance / 1000, min: route.duration / 60, at: Date.now() };
      const keys = Object.keys(store);
      if (keys.length > 200)
        keys
          .sort((x, y) => store[x].at - store[y].at)
          .slice(0, keys.length - 200)
          .forEach((k) => delete store[k]);
      try {
        localStorage.setItem(ROAD_KEY, JSON.stringify(store));
      } catch (e) {
        window.softErr?.(e);
      }
      rerenderSoon();
    } catch (e) {
      roadFailed.add(key); // in dieser Sitzung nicht erneut fragen
    } finally {
      roadPending.delete(key);
    }
  }
  // Gemerkte Straßenroute für die Etappe – oder null (und im Hintergrund abfragen).
  function roadRoute(label, a, b) {
    const profile = ROAD_PROFILE[label];
    if (!profile || !a || !b) return null;
    const key = roadKey(profile, a, b),
      hit = roadStore()[key];
    if (hit) return hit;
    if (
      !roadPending.has(key) &&
      !roadFailed.has(key) &&
      (typeof navigator === 'undefined' || navigator.onLine !== false)
    )
      fetchRoad(profile, a, b, key);
    return null;
  }
  // Ist man an diesem Tag mit dem Auto unterwegs? Am Wechseltag zählt die Etappe, sonst die Anreise zur Station.
  function carDay(day) {
    const car = (tr) => transportMode(tr).label === 'Mietwagen';
    const leg = computedData.findIndex((c, i) => c && c.isoEnd === day && places[i + 1]);
    if (leg >= 0) return car(places[leg + 1].transport);
    const i = computedData.findIndex((c) => c && c.isoStart <= day && day <= c.isoEnd);
    return i >= 0 && !!places[i] && car(transportInto(i));
  }
  // Straßenroute in die Schätzung übernehmen: Auto/zu Fuß wie geliefert, Bus etwas langsamer plus Halte.
  function applyRoad(est, label, road) {
    const min = label === 'Bus' ? road.min * 1.3 + 15 : road.min;
    return Object.assign({}, est, { dist: road.km, min, road: true });
  }

  // Alles Nötige zur Etappe Station i → Station i+1.
  function legInfo(i) {
    const from = places[i],
      to = places[i + 1];
    if (!from || !to) return null;
    const a = endpoint(from),
      b = endpoint(to);
    const fromName = clean(from.name),
      toName = clean(to.name);
    const info = {
      from,
      to,
      fromName,
      toName,
      a,
      b,
      day: computedData[i]?.isoEnd || '',
      km: null,
      est: null,
    };
    if (a && b) {
      info.km = distanceKm(a.lat, a.lng, b.lat, b.lng);
      const label = transportMode(to.transport).label;
      info.est =
        estimateFor(label, a, b, info.km) ||
        (isJapan(a) && isJapan(b) ? estimate(a, b, info.km) : estimateFor('Zug', a, b, info.km));
      info.est.dist = info.est.dist ?? info.km * 1.25;
      const road = roadRoute(label, a, b);
      if (road) info.est = applyRoad(info.est, label, road);
      info.est.gm = info.est.gm || 'transit';
    }
    // Ziel/Start der Route: Hotel-Koordinaten, sonst der Hotelname (Google Maps findet das Hotel),
    // erst ohne Hotel die Stationsmitte – sonst endet die Route irgendwo in der Stadt bzw. Region.
    const where = (pt, p, name) =>
      pt?.hotel
        ? `${pt.lat},${pt.lng}`
        : p.hotel
          ? `${p.hotel}, ${name}`
          : pt
            ? `${pt.lat},${pt.lng}`
            : name;
    info.gmaps =
      'https://www.google.com/maps/dir/?api=1&origin=' +
      encodeURIComponent(where(a, from, fromName)) +
      '&destination=' +
      encodeURIComponent(where(b, to, toName)) +
      '&travelmode=' +
      (info.est ? info.est.gm : 'transit');
    info.japan =
      a && b
        ? isJapan(a) && isJapan(b)
        : typeof tripCountry === 'string' && /japan/i.test(tripCountry);
    return info;
  }

  // Symbol der Etappe passend zum gewählten Verkehrsmittel (ohne Auswahl: Zug wie bisher)
  function legIcon(info) {
    const m = transportMode(info.to.transport);
    return m.label ? ico(m.icon, m.fb) : ico('train-simple', '🚆');
  }
  const onRails = (info) => ['', 'Zug', 'Bus'].includes(transportMode(info.to.transport).label);
  // Mit Abfahrt und Ankunft der Buchung die echte Dauer, sonst die Schätzung.
  function bookedMinutes(t) {
    if (!t || !/^\d{2}:\d{2}$/.test(t.dep || '') || !/^\d{2}:\d{2}$/.test(t.arr || '')) return null;
    const m = (s) => {
      const [h, mi] = s.split(':').map(Number);
      return h * 60 + mi;
    };
    let d = m(t.arr) - m(t.dep);
    if (d <= 0) d += 1440; // Ankunft am Folgetag
    return d;
  }
  function summaryText(info) {
    if (info.km == null)
      return _t('transit.zugverbindungenZwischenStationen.distanzUnbekanntKeineKoordinaten');
    const real = bookedMinutes(info.to.transit);
    const ca = _t('transit.misc.ca');
    return `${transportModeText(info.est.mode)} · ${info.est.road ? '' : ca}${fmtKm(info.est.dist)} · ${real != null ? fmtDuration(real) : `${info.est.road && info.est.mode !== 'Bus' ? '' : ca}${fmtDuration(info.est.min)}`}`;
  }
  // Eingeklappte Zeile: zuerst immer Verkehrsmittel, Entfernung und Dauer, dann kurz die Buchung
  // (Nummer/Fahrzeug und Abfahrt) – alle Einzelheiten stehen beim Aufklappen.
  // Ein Mietwagen gilt oft für mehrere Etappen hintereinander (gleiche Buchung). Hat diese Etappe selbst
  // keine Buchung/Anhänge, aber eine unmittelbar benachbarte Mietwagen-Etappe, zeigt sie deren Buchung mit.
  // Es wird nichts kopiert: Ändern oder Anhängen bei einer der Etappen gilt für alle.
  const hasTransit = (p) =>
    !!(p.transit && (p.transit.train || p.transit.dep || p.transit.seat || p.transit.note));
  const hasAttach = (p) =>
    (window.documentsFeature?.byRef?.(`leg:${Number(p.id)}`) || []).length > 0;
  const isCarLeg = (p) => transportMode(p.transport).label === 'Mietwagen';
  // Nächste unmittelbar benachbarte Mietwagen-Etappe (erst davor, dann danach), die `has` erfüllt.
  function carNeighbor(to, has) {
    if (!to || !isCarLeg(to)) return null;
    const i = places.indexOf(to);
    for (const step of [-1, 1])
      for (let k = i + step; k >= 1 && k < places.length && isCarLeg(places[k]); k += step)
        if (has(places[k])) return places[k];
    return null;
  }
  // Buchungsangaben und Anhänge getrennt: beides kann nur an einer der Etappen stehen.
  const sharedSource = (to) => (hasTransit(to) ? null : carNeighbor(to, hasTransit));
  const attachSource = (to) => (hasAttach(to) ? null : carNeighbor(to, hasAttach));
  const effTransit = (info) => info.to.transit || sharedSource(info.to)?.transit || null;
  function lineText(info) {
    const t = effTransit(info);
    const short = t
      ? [t.train, t.dep ? _t('transit.misc.abT', { t: t.dep }) : ''].filter(Boolean).join(' · ')
      : '';
    return [summaryText(info), short].filter(Boolean).join(' · ');
  }
  // Verkehrsmittel der Etappe noch nicht gewählt: „Transport offen“ in der Akzentfarbe voran
  // Ohne Verkehrsmittel oder ohne gebuchte Verbindung/angehängte Bestätigung: „Transport offen“.
  function isOpenLeg(info) {
    const tr = String(info.to.transport || '').trim();
    return !tr || /^ausstehend$/i.test(tr);
  }
  function isBooked(t, ref) {
    return (
      !!(t && (t.train || t.dep || t.seat)) ||
      !!(window.documentsFeature?.byRef?.(ref) || []).length
    );
  }
  const lacksBooking = (info) =>
    isOpenLeg(info) ||
    !(
      isBooked(info.to.transit, `leg:${Number(info.to.id)}`) ||
      sharedSource(info.to) ||
      attachSource(info.to)
    );
  // Kommende Etappen ohne Buchung (für die Vorschläge bei den ToDos)
  function unbooked() {
    return places
      .map((_, i) => legInfo(i))
      .filter((x) => x && (!x.day || x.day >= todayISO()) && lacksBooking(x))
      .map((x) => ({
        to: x.toName,
        day: x.day,
        mode: isOpenLeg(x) ? '' : transportModeText(x.to.transport),
      }));
  }
  function lineHtml(info) {
    const flag = lacksBooking(info) ? _t('transit.misc.transportOffen') : '';
    return (
      (flag ? `<span class="open-flag"><span class="is-open">${flag}</span> · </span>` : '') +
      esc(lineText(info))
    );
  }
  // Angaben der gebuchten Verbindung als Liste; Gate heißt bei Flügen "Gate", sonst "Gleis".
  function bookedParts(t) {
    const gateLbl = /^[A-Z]{2} \d/.test(t.train || '')
      ? _t('transit.label.gate')
      : _t('transit.label.gleis');
    // Abflughafen/Abfahrtsort: reines Kürzel ("NRT") lesbar machen ("Tokyo Narita (NRT)")
    const from = t.from
      ? window.bookingRead?.airportLabel && /^[A-Z]{3}$/.test(t.from)
        ? window.bookingRead.airportLabel(t.from)
        : t.from
      : '';
    return [
      t.train,
      from,
      t.dep ? _t('transit.zugverbindungenZwischenStationen.abDepUhr', { dep: t.dep }) : '',
      t.arr ? _t('transit.zugverbindungenZwischenStationen.anArrUhr', { arr: t.arr }) : '',
      t.terminal ? `${_t('transit.zugverbindungenZwischenStationen.terminal')} ${t.terminal}` : '',
      t.gate ? _t('rest2.modB.angabe', { l: gateLbl, v: t.gate }) : '',
      t.seat
        ? /^Nr\.\s/.test(t.seat)
          ? _t('rest2.modB.buchungsnr', { nr: t.seat.replace(/^Nr\.\s+/, '') })
          : _t('rest2.modB.angabe', { l: _t('transit.label.sitz'), v: t.seat })
        : '',
    ].filter(Boolean);
  }
  function connectionHtml(t) {
    if (!t) return '';
    const parts = bookedParts(t);
    return `<div class="transit-conn">
                <div class="transit-conn-main">${ico('ticket', '🎫')}<span>${esc(parts.join(' · ') || _t('transit.zugverbindungenZwischenStationen.verbindung'))}</span></div>
                ${t.note ? `<div class="transit-conn-note">${esc(t.note)}</div>` : ''}
            </div>`;
  }
  // Gemeinsamer Inhalt für Stationsliste und Tagesplan.
  function bodyHtml(info, idx) {
    const ends =
      info.km == null
        ? ''
        : `${info.a.hotel || info.from.hotel ? _t('transit.zugverbindungenZwischenStationen.hotel') : _t('transit.zugverbindungenZwischenStationen.stationsmitte')} → ${info.b.hotel || info.to.hotel ? _t('transit.zugverbindungenZwischenStationen.hotel') : _t('transit.zugverbindungenZwischenStationen.stationsmitte')}`;
    const basis =
      info.km == null
        ? _t('rest2.modB.ohneKoordinaten')
        : info.est.road
          ? _t(
              'transit.zugverbindungenZwischenStationen.endsStrassenrouteDistOpenstreetmapLuftlinie',
              {
                ends,
                dist: esc(fmtKm(info.est.dist)),
                km: esc(fmtKm(info.km)),
                p:
                  info.est.mode === 'Bus'
                    ? _t(
                        'transit.zugverbindungenZwischenStationen.busfahrzeitAusDerAutofahrzeitGeschaetzt',
                      )
                    : _t('transit.zugverbindungenZwischenStationen.fahrzeitOhneVerkehrUndPausen'),
              },
            )
          : _t('transit.zugverbindungenZwischenStationen.pP2LuftlinieKmGeschaetzt', {
              p:
                info.a.hotel || info.from.hotel
                  ? _t('transit.zugverbindungenZwischenStationen.hotel')
                  : _t('transit.zugverbindungenZwischenStationen.stationsmitte'),
              p2:
                info.b.hotel || info.to.hotel
                  ? _t('transit.zugverbindungenZwischenStationen.hotel')
                  : _t('transit.zugverbindungenZwischenStationen.stationsmitte'),
              km: esc(fmtKm(info.km)),
              mode: esc(transportModeText(info.est.mode)),
              p3: info.est.note ? ` (${esc(info.est.note)})` : '',
              p4:
                info.km > 900 && info.est.mode !== 'Flug'
                  ? _t('transit.zugverbindungenZwischenStationen.flugIstGgfSchneller')
                  : '',
            });
    const src = sharedSource(info.to);
    const t = info.to.transit;
    const srcName = src ? clean(src.name) : '';
    const sharedHtml = src
      ? `<div class="transit-shared">${connectionHtml(src.transit)}<p class="transit-conn-note">${esc(_t('transit.misc.gleicheBuchung', { name: srcName }))}</p>
            <div class="transit-actions"><button type="button" class="transit-link transit-edit" data-i="${places.indexOf(src) - 1}">${ico('pencil-simple', '✏️')}<span>${esc(_t('transit.misc.buchungBearbeiten', { name: srcName }))}</span></button></div>
</div>`
      : '';
    const attSrc = attachSource(info.to);
    const attLabel = `${info.fromName} → ${info.toName}`;
    const attSharedHtml =
      attSrc && typeof attachHtml === 'function'
        ? `<div class="transit-shared"><p class="transit-conn-note">${esc(_t('transit.misc.gleicheAnhaenge', { name: clean(attSrc.name) }))}</p>${attachHtml('leg:' + attSrc.id, 'transport', attLabel)}</div>`
        : '';
    // Verkehrsmittel der Etappe: immer sichtbar und vom Nutzer gewählt (bestimmt auch das Symbol zwischen den Stationen)
    const quickModes = quickModesHtml(transportMode(info.to.transport).label, 'leg', idx);
    // Ebene 1: gebuchte Verbindung, ein Knopf für Transport und Buchung, Anhänge.
    // Ebene 2 („Routen und Richtwert“): Karten-Links und die Erklärung der Schätzung.
    return `
            ${quickModes}
            ${connectionHtml(t)}
            ${sharedHtml}
            <div class="transit-actions">
                <button type="button" class="transit-link transit-edit" data-i="${idx}">${ico(t ? 'pencil-simple' : 'plus', t ? '✏️' : '+')}<span>${t ? _t('transit.zugverbindungenZwischenStationen.transportUndBuchungAendern') : _t('transit.zugverbindungenZwischenStationen.transportUndBuchungEintragen')}</span></button>
            </div>
            ${window.connections?.html(info, idx) || ''}
            ${attSharedHtml}
            ${typeof attachHtml === 'function' && !attSrc ? attachHtml('leg:' + info.to.id, 'transport', `${info.fromName} → ${info.toName}`) : ''}
            <details class="transit-routes">
                <summary>${ico('map-trifold', '🗺')}<span>${_t('transit.zugverbindungenZwischenStationen.routenUndRichtwert')}</span>${ico('caret-down')}</summary>
                <div class="transit-actions">
                    <a class="transit-link" href="${esc(info.gmaps)}" target="_blank" rel="noopener">${ico('map-trifold', '🗺')}<span>${info.est && info.est.gm === 'driving' ? _t('transit.zugverbindungenZwischenStationen.routeInGoogleMapsAuto') : info.est && info.est.gm === 'walking' ? _t('transit.zugverbindungenZwischenStationen.routeInGoogleMapsZu') : _t('transit.zugverbindungenZwischenStationen.verbindungInGoogleMapsOepnv')}</span></a>
                    ${
                      info.japan && onRails(info)
                        ? `<a class="transit-link" href="${getLanguage() === 'ja' ? 'https://www.jorudan.co.jp/' : 'https://world.jorudan.co.jp/mln/en/'}" target="_blank" rel="noopener">${ico('train', '🚄')}<span>${_t('transit.zugverbindungenZwischenStationen.japanTransitPlannerJorudan')}</span></a>
                    <a class="transit-link" href="${getLanguage() === 'ja' ? 'https://www.navitime.co.jp/' : 'https://japantravel.navitime.com/en/'}" target="_blank" rel="noopener">${ico('compass', '🧭')}<span>${_t('transit.zugverbindungenZwischenStationen.navitimeJapanTravel')}</span></a>`
                        : ''
                    }
                </div>
                <p class="transit-basis">${basis}</p>
            </details>`;
  }
  // Auswahl des Verkehrsmittels (Etappe, Anreise, Rückreise): immer sichtbar, Wahl durch den Nutzer.
  function quickModesHtml(curMode, kind, idx) {
    return `<div class="chip-group transit-quick" role="radiogroup" aria-label="${esc(_t('transit.misc.verkehrsmittel'))}">${TRANSPORT_MODES.map((m) => `<button type="button" class="chip chip-sm${m.label === curMode ? ' active' : ''}" role="radio" aria-checked="${m.label === curMode}" data-mode="${esc(m.label)}" data-kind="${kind}" data-i="${idx}">${ico(m.icon, m.fb)} ${esc(transportModeText(m.label))}</button>`).join('')}</div>`;
  }
  // Verkehrsmittel direkt an der Etappe setzen; Zusatz (z. B. „LH 716“) bleibt, wenn das Mittel gleich bleibt.
  function quickMode(kind, idx, mode) {
    if (kind === 'leg' && !places[idx + 1]) return;
    if (transportLabelFor(kind, idx) === mode) return;
    setTransport(kind, idx, mode);
    saveData();
    window.renderPlaces?.();
    window.renderDayPlan?.();
  }
  function wire(root) {
    root
      .querySelectorAll('.transit-quick .chip')
      .forEach((b) =>
        b.addEventListener('click', () =>
          quickMode(b.dataset.kind || 'leg', +b.dataset.i, b.dataset.mode),
        ),
      );
    root
      .querySelectorAll('.transit-edit')
      .forEach((b) => b.addEventListener('click', () => openEditor(+b.dataset.i)));
  }

  // Stationsliste: aufklappbarer Abschnitt unter dem Transport-Knopf der Etappe.
  function legEl(i) {
    const info = legInfo(i);
    const el = document.createElement('details');
    el.className = 'transit-leg';
    if (!info) return el;
    const key = String(info.to.id);
    el.open = openLegs.has(key);
    el.addEventListener('toggle', () => {
      el.open ? openLegs.add(key) : openLegs.delete(key);
    });
    el.innerHTML = `
            <summary>${legIcon(info)}<span class="transit-sum-text"><b>${_t('transit.zugverbindungenZwischenStationen.weiterNachToname', { toName: esc(info.toName) })}</b><small>${lineHtml(info)}</small></span>${ico('caret-down')}</summary>
            <div class="transit-body">${bodyHtml(info, i)}</div>`;
    wire(el);
    return el;
  }

  // Tagesplan: Block in die Karte des Wechseltags einfügen bzw. eigene Tageskarte anlegen.
  // ─── Editor für die gebuchte Verbindung ──────────────────────────────
  let editIdx = -1;
  let editKind = 'leg'; // 'leg' (Etappe nach places[idx+1]) | 'arrival' (Anreise nach places[0]) | 'return' (Rückreise)
  function bookingOf(kind, idx) {
    if (kind === 'arrival') return places[0]?.transit || null;
    if (kind === 'return') return window.tripBooking?.return || null;
    return places[idx + 1]?.transit || null;
  }
  function setBooking(kind, idx, value) {
    if (kind === 'arrival') places[0].transit = value;
    else if (kind === 'return') window.tripBooking.return = value;
    else places[idx + 1].transit = value;
  }
  function dialog() {
    let d = document.getElementById('modal-transit');
    if (d) return d;
    d = document.createElement('dialog');
    d.id = 'modal-transit';
    d.setAttribute('aria-labelledby', 'modal-transit-title');
    d.innerHTML = `
            <h3 id="modal-transit-title">${_t('transit.zugverbindungenZwischenStationen.transportUndBuchung')}</h3>
            <div class="dialog-body">
                <p class="tr-route" id="transit-route"></p>
                <div class="chip-group tr-modes" id="transit-modes" role="radiogroup" aria-label="${_t('transit.zugverbindungenZwischenStationen.transportmittelWaehlen')}"></div>
                <div class="form-group"><label for="transit-tdetail">${_t('transit.zugverbindungenZwischenStationen.zusatzZumTransportmittelOptional')}</label><input type="text" id="transit-tdetail" maxlength="80" placeholder="${_t('transit.zugverbindungenZwischenStationen.zBJrPassNachtzug')}"></div>
                <div class="form-group"><label for="transit-train">${_t('transit.zugverbindungenZwischenStationen.zug')}</label><input type="text" id="transit-train" maxlength="60" placeholder="${_t('transit.zugverbindungenZwischenStationen.zBNozomi215')}"></div>
                <div class="form-group"><label for="transit-from">${_t('transit.zugverbindungenZwischenStationen.abfahrtVon')}</label><input type="text" id="transit-from" maxlength="60" placeholder="${_t('transit.zugverbindungenZwischenStationen.zBTokyoStation')}" autocomplete="off"></div>
                <div class="input-row tr-times">
                    <div class="form-group"><label for="transit-dep">${_t('transit.zugverbindungenZwischenStationen.abfahrt')}</label><input type="time" id="transit-dep"></div>
                    <div class="form-group"><label for="transit-arr">${_t('transit.zugverbindungenZwischenStationen.ankunft')}</label><input type="time" id="transit-arr"></div>
                </div>
                <p class="form-hint">${_t('transit.zugverbindungenZwischenStationen.mitAnkunftszeitWeissDieApp')}</p>
                <div class="form-group" id="transit-terminal-wrap"><label for="transit-terminal">${_t('transit.zugverbindungenZwischenStationen.terminal')}</label><input type="text" id="transit-terminal" maxlength="20" placeholder="${_t('transit.label.zB2')}" autocomplete="off"></div>
                <div class="form-group" id="transit-gate-wrap"><label for="transit-gate">${_t('transit.zugverbindungenZwischenStationen.gate')}</label><input type="text" id="transit-gate" maxlength="20" placeholder="${_t('transit.label.zB23')}" autocomplete="off"></div>
                <div class="form-group" id="transit-seat-wrap"><label for="transit-seat">${_t('transit.zugverbindungenZwischenStationen.sitz')}</label><input type="text" id="transit-seat" maxlength="40" placeholder="${_t('transit.label.zB18k')}" autocomplete="off"></div>
                <div class="form-group"><label for="transit-note">${_t('transit.zugverbindungenZwischenStationen.notiz')}</label><textarea id="transit-note" maxlength="200" placeholder="${_t('transit.zugverbindungenZwischenStationen.zBJrPassSitz')}"></textarea></div>
            </div>
            <div class="dialog-actions">
                <button type="button" class="btn" id="transit-save">${_t('transit.zugverbindungenZwischenStationen.speichern')}</button>
                <button type="button" class="btn btn-danger" id="transit-del">${_t('transit.zugverbindungenZwischenStationen.verbindungEntfernen')}</button>
                <button type="button" class="btn btn-secondary" id="transit-cancel">${_t('transit.zugverbindungenZwischenStationen.abbrechen')}</button>
            </div>`;
    document.body.appendChild(d);
    d.querySelector('#transit-save').addEventListener('click', save);
    d.querySelector('#transit-del').addEventListener('click', remove);
    d.querySelector('#transit-cancel').addEventListener('click', () => d.close());
    return d;
  }
  // kind: 'leg' (Etappe idx → idx+1), 'arrival' (Anreise nach der ersten Station), 'return' (Rückreise ab der letzten).
  function openEditor(idx, kind = 'leg') {
    editIdx = idx;
    editKind = kind;
    if (kind === 'leg' && (!places[idx] || !places[idx + 1])) return;
    if (kind !== 'leg' && !places.length) return;
    const d = dialog(),
      t = bookingOf(kind, idx) || {};
    const route =
      kind === 'arrival'
        ? _t('transit.misc.anreiseNach', { name: clean(places[0].name) })
        : kind === 'return'
          ? _t('transit.zugverbindungenZwischenStationen.rueckreiseAbName', {
              name: clean(places[places.length - 1].name),
            })
          : `${clean(places[idx].name)} → ${clean(places[idx + 1].name)}`;
    d.querySelector('#transit-route').textContent = route;
    renderModes(d, kind, idx);
    applyLabels(d, transportLabelFor(kind, idx));
    d.querySelector('#transit-tdetail').value = transportDetail(transportOf(kind, idx));
    d.querySelector('#transit-train').value = t.train || '';
    d.querySelector('#transit-dep').value = t.dep || '';
    d.querySelector('#transit-arr').value = t.arr || '';
    d.querySelector('#transit-from').value = t.from || '';
    d.querySelector('#transit-seat').value = t.seat || '';
    d.querySelector('#transit-terminal').value = t.terminal || '';
    d.querySelector('#transit-gate').value = t.gate || '';
    d.querySelector('#transit-note').value = t.note || '';
    d.querySelector('#transit-del').hidden = !bookingOf(kind, idx);
    d.showModal();
  }
  // Transportmittel (Text) der Verbindung: Anreise/Rückreise bzw. Zielstation der Etappe.
  function transportOf(kind, idx) {
    const tr =
      kind === 'arrival'
        ? arrivalTransport
        : kind === 'return'
          ? returnTransport
          : places[idx + 1]?.transport || '';
    const v = clean(tr || '');
    return v === 'Ausstehend' ? '' : v;
  }
  function setTransport(kind, idx, value) {
    if (kind === 'arrival') arrivalTransport = value;
    else if (kind === 'return') returnTransport = value;
    else if (places[idx + 1]) places[idx + 1].transport = value || 'Ausstehend';
  }
  function transportLabelFor(kind, idx) {
    return transportMode(transportOf(kind, idx)).label;
  }
  // Zusatz hinter dem Transportmittel („Flug · LH 716“ → „LH 716“).
  function transportDetail(cur) {
    const mode = transportMode(cur);
    return cur && mode.label && cur.startsWith(mode.label)
      ? cur.slice(mode.label.length).replace(/^\s*[·,–-]\s*/, '')
      : cur && !mode.label
        ? cur
        : '';
  }
  function renderModes(d, kind, idx) {
    const box = d.querySelector('#transit-modes');
    const cur = transportLabelFor(kind, idx);
    box.innerHTML = TRANSPORT_MODES.map((m) => {
      const on = cur === m.label;
      return `<button type="button" class="chip${on ? ' active' : ''}" role="radio" aria-checked="${on}" data-mode="${esc(m.label)}">${ico(m.icon, m.fb)} ${esc(transportModeText(m.label))}</button>`;
    }).join('');
    box.querySelectorAll('.chip').forEach(
      (c) =>
        (c.onclick = () => {
          const wasOn = c.classList.contains('active');
          box.querySelectorAll('.chip').forEach((x) => {
            x.classList.remove('active');
            x.setAttribute('aria-checked', 'false');
          });
          if (!wasOn) {
            c.classList.add('active');
            c.setAttribute('aria-checked', 'true');
          }
          applyLabels(d, wasOn ? '' : c.dataset.mode);
        }),
    );
  }
  // Beschriftung der Felder je Verkehrsmittel: Flug und Bahn haben andere Angaben als Bus oder Auto.
  function applyLabels(d, mode) {
    // Flug: Terminal, Gate, Sitz. Bahn: Gleis (Gate-Feld) und Wagen/Sitz. Andere: nur ein Angabenfeld.
    const L = {
      Flug: {
        from: _t('transit.label.abflughafen'),
        from_ph: _t('transit.label.zBTokyoNaritaNrt'),
        train: _t('transit.label.flugnummer'),
        train_ph: _t('transit.label.zBLh716'),
        dep: _t('transit.label.abflug'),
        arr: _t('transit.label.landung'),
        gate: _t('transit.label.gate'),
        gate_ph: _t('transit.label.zB23'),
        terminal: true,
        seat: _t('transit.label.sitz'),
        seat_ph: _t('transit.label.zB18k'),
      },
      Bus: {
        from: _t('transit.zugverbindungenZwischenStationen.abfahrtVon'),
        from_ph: _t('transit.label.zBBusterminalShinjuku'),
        train: _t('transit.zugverbindungenZwischenStationen.linieVerbindung'),
        train_ph: _t('transit.label.zBBusNr12'),
        dep: _t('transit.zugverbindungenZwischenStationen.abfahrt'),
        seat: _t('transit.label.haltestelleSitz'),
        seat_ph: _t('transit.label.zBShinjukuBahnhofSitz'),
      },
      Fähre: {
        from: _t('transit.label.hafen'),
        from_ph: _t('transit.label.zBHafenKagoshima'),
        train: _t('transit.zugverbindungenZwischenStationen.schiffVerbindung'),
        train_ph: _t('transit.label.zBFerrySeaStar'),
        dep: _t('transit.zugverbindungenZwischenStationen.abfahrt'),
        seat: _t('transit.label.terminalKabine'),
        seat_ph: _t('transit.label.zBTerminal1Kabine'),
      },
      Mietwagen: {
        from: _t('transit.label.abholort'),
        from_ph: _t('transit.label.zBShinOsaka'),
        train: _t('transit.label.abholungFahrzeug'),
        train_ph: _t('transit.label.zBToyotaAqua'),
        dep: _t('transit.label.abholzeit'),
        arr: _t('transit.zugverbindungenZwischenStationen.ankunftAmZiel'),
        seat: _t('transit.zugverbindungenZwischenStationen.stationBuchungsnr'),
        seat_ph: _t('transit.label.zBShinOsaka12345'),
      },
      default: {
        from: _t('transit.label.abfahrtsbahnhof'),
        from_ph: _t('transit.zugverbindungenZwischenStationen.zBTokyoStation'),
        train: _t('transit.label.zug'),
        train_ph: _t('transit.label.zBNozomi215'),
        dep: _t('transit.zugverbindungenZwischenStationen.abfahrt'),
        gate: _t('transit.label.gleis'),
        gate_ph: _t('transit.label.zB14'),
        seat: _t('transit.label.wagenSitz'),
        seat_ph: _t('transit.label.zB712a'),
      },
    };
    const x = L[mode] || L.default;
    d.querySelector('#transit-terminal-wrap').hidden = !x.terminal;
    d.querySelector('#transit-gate-wrap').hidden = !x.gate;
    const set = (id, text, ph) => {
      const lab = d.querySelector(`label[for="${id}"]`),
        inp = d.querySelector('#' + id);
      if (lab && text) lab.textContent = text;
      if (inp && ph !== undefined) inp.placeholder = ph;
    };
    set('transit-from', x.from, x.from_ph);
    set('transit-train', x.train, x.train_ph);
    set('transit-dep', x.dep);
    set('transit-arr', x.arr || _t('transit.zugverbindungenZwischenStationen.ankunft'));
    set('transit-seat', x.seat, x.seat_ph);
    set('transit-gate', x.gate, x.gate_ph);
  }
  function save() {
    const d = dialog();
    const kind = editKind;
    if (kind === 'leg' && !places[editIdx + 1]) {
      d.close();
      return;
    }
    const previous = bookingOf(kind, editIdx);
    const leg = kind === 'leg' ? places[editIdx + 1] : null;
    const wasOpen = leg && openLegs.has(String(leg.id));
    const v = (id) => d.querySelector(id).value;
    const prevTransport = transportOf(kind, editIdx);
    const mode = d.querySelector('#transit-modes .chip.active')?.dataset.mode || '';
    const tdetail = v('#transit-tdetail').trim().slice(0, 80);
    setTransport(kind, editIdx, [mode, tdetail].filter(Boolean).join(' · '));
    setBooking(
      kind,
      editIdx,
      normTransit({
        train: v('#transit-train'),
        dep: v('#transit-dep'),
        arr: v('#transit-arr'),
        from: v('#transit-from'),
        terminal: v('#transit-terminal'),
        gate: v('#transit-gate'),
        seat: v('#transit-seat'),
        note: v('#transit-note'),
      }),
    );
    if (leg) openLegs.add(String(leg.id));
    const current = bookingOf(kind, editIdx);
    if (!saveData()) {
      setBooking(kind, editIdx, previous);
      setTransport(kind, editIdx, prevTransport);
      if (leg) {
        if (wasOpen) openLegs.add(String(leg.id));
        else openLegs.delete(String(leg.id));
      }
      return;
    }
    d.close();
    haptic();
    showToast(
      current
        ? _t('transit.zugverbindungenZwischenStationen.transportUndBuchungGespeichert')
        : _t('transit.zugverbindungenZwischenStationen.gespeichertKeineBuchungHinterlegt'),
    );
  }
  function remove() {
    const d = dialog(),
      kind = editKind;
    d.close();
    const prev = bookingOf(kind, editIdx);
    if (!prev) return;
    setBooking(kind, editIdx, null);
    haptic();
    saveData();
    showUndoToast(_t('transit.zugverbindungenZwischenStationen.verbindungEntfernt'), () => {
      setBooking(kind, editIdx, prev);
      saveData();
    });
  }

  window.transit = {
    unbooked,
    isBooked,
    legEl,
    legInfo,
    carDay,
    roadByCar: (a, b) => roadRoute('Mietwagen', a, b),
    openEditor,
    bookingOf,
    connectionHtml,
    quickModesHtml,
    quickMode,
  };
  // Skript lädt nach app.js – evtl. schon gerenderte Listen einmal nachziehen.
  if (typeof places !== 'undefined' && places.length) {
    try {
      window.renderPlaces?.();
      window.renderDayPlan?.();
    } catch (e) {
      console.warn('transit:', e);
    }
  }
})();
