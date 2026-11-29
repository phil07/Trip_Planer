// ─── ZUGVERBINDUNGEN ZWISCHEN STATIONEN ─────────────────────────────────
// „Weiter nach …“ in der Stationsliste und im Tagesplan am Tag des Stationswechsels:
// Luftlinie, grob geschätzte Fahrzeit (Heuristik, klar als „ca.“ markiert), Links zu
// Google Maps (ÖPNV) und zu den japanischen Fahrplanauskünften sowie optional die
// tatsächlich gebuchte Verbindung. Die liegt – wie das Transportmittel – im
// transit-Feld der ZIELstation (normTransit in app.js normalisiert sie beim Laden).
(() => {
    // Ungefähre Lage der Shinkansen-Bahnhöfe (Tokaido/Sanyo/Kyushu/Tohoku/Joetsu/Hokuriku/Hokkaido).
    const SHINKANSEN = [
        [35.681, 139.767], [35.628, 139.739], [35.507, 139.617], [35.906, 139.624], [35.256, 139.155], [35.104, 139.078],
        [35.126, 138.911], [34.972, 138.389], [34.704, 137.735], [34.763, 137.382], [35.171, 136.882], [35.316, 136.686],
        [35.315, 136.290], [34.986, 135.759], [34.733, 135.500], [34.706, 135.196], [34.827, 134.691], [34.666, 133.918],
        [34.489, 133.362], [34.398, 132.475], [34.094, 131.396], [33.886, 130.882], [33.590, 130.421], [32.790, 130.689],
        [31.584, 130.541], [32.752, 129.870], [36.559, 139.898], [37.398, 140.388], [37.754, 140.459], [38.260, 140.882],
        [38.248, 140.328], [39.701, 141.136], [39.717, 140.129], [40.827, 140.694], [41.905, 140.649], [36.322, 139.013],
        [37.912, 139.062], [36.343, 138.635], [36.643, 138.189], [36.701, 137.213], [36.578, 136.648], [36.062, 136.223],
        [35.645, 136.075]
    ];
    const SERVED_KM = 25; // so nah am Shinkansen-Bahnhof gilt ein Ort als „angebunden“
    const openLegs = new Set(); // aufgeklappte Etappen überstehen das Neu-Rendern der Liste

    const hasGeo = (lat, lng) => typeof lat === 'number' && typeof lng === 'number' && (lat !== 0 || lng !== 0);
    // Hotel → Hotel, wenn Koordinaten da sind, sonst Stationsmittelpunkt; ohne Koordinaten nur der Name.
    function endpoint(p) {
        if (hasGeo(p.hotelLat, p.hotelLng)) return { lat: p.hotelLat, lng: p.hotelLng, hotel: true };
        if (hasGeo(p.lat, p.lng)) return { lat: p.lat, lng: p.lng, hotel: false };
        return null;
    }
    function nearestShinkansen(pt) {
        let best = null, bestD = Infinity;
        SHINKANSEN.forEach(([lat, lng]) => {
            const d = distanceKm(pt.lat, pt.lng, lat, lng);
            if (d < bestD) { bestD = d; best = { lat, lng }; }
        });
        return { st: best, d: bestD };
    }
    const shinMin = km => km * 1.25 / 220 * 60 + 20;
    const regMin = km => km * 1.25 / 70 * 60;
    const isJapan = pt => pt.lat > 24 && pt.lat < 46 && pt.lng > 122 && pt.lng < 146;

    // Heuristik: beide Enden nahe am Netz → Shinkansen; ein Ende abseits → Zubringer per
    // Regionalzug + Shinkansen dazwischen (wenn das kürzer wirkt als komplett Regionalzug).
    function estimate(a, b, km) {
        if (km < 40) return { min: regMin(km), mode: 'Zug' };
        const na = nearestShinkansen(a), nb = nearestShinkansen(b);
        const accA = na.d > SERVED_KM ? na.d : 0, accB = nb.d > SERVED_KM ? nb.d : 0;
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
        'Flug':      { f: 1.0,  kmh: 750, fix: 180, note: 'inkl. ca. 3 Std. für Anreise zum Flughafen, Check-in und Boarding', gm: 'transit' },
        'Zug':       { f: 1.25, kmh: 90,  fix: 10,  gm: 'transit' },
        'Bus':       { f: 1.3,  kmh: 60,  fix: 15,  gm: 'transit' },
        'Mietwagen': { f: 1.3,  kmh: 75,  fix: 10,  gm: 'driving' },
        'Fähre':     { f: 1.15, kmh: 30,  fix: 45,  gm: 'transit' },
        'Zu Fuß':    { f: 1.25, kmh: 5,   fix: 0,   gm: 'walking' }
    };
    // Wird für eine Etappe ein Transportmittel gewählt, bestimmt es Strecke und Dauer; ohne Auswahl
    // gilt wie bisher die Bahn-Heuristik.
    function estimateFor(label, a, b, km) {
        const m = MODES[label];
        if (!m) return null;
        let min, dist = km * m.f, mode = label;
        if (label === 'Zug' && isJapan(a) && isJapan(b)) {
            min = estimate(a, b, km).min; // Japan: Schnellzug-Netz berücksichtigt, im Text trotzdem einfach „Zug“
        } else if (label === 'Flug') {
            // Sehr kurze Strecken: Flughafen-Aufwand bleibt, die Flugzeit ist aber mindestens 30 Min.
            min = Math.max(30, km / m.kmh * 60 + 15) + m.fix;
        } else {
            min = dist / m.kmh * 60 + m.fix;
        }
        return { min, mode, dist, note: m.note || '', gm: m.gm };
    }
    function fmtDuration(min) {
        const m = Math.max(5, Math.round(min / 5) * 5), h = Math.floor(m / 60), r = m % 60;
        return h ? `${h} Std.${r ? ` ${r} Min.` : ''}` : `${r} Min.`;
    }
    const fmtKm = km => `${km < 10 ? km.toFixed(1).replace('.', ',') : Math.round(km)} km`;

    // ─── Echte Straßenroute (OSRM, OpenStreetMap) ─────────────────────────
    // Für Mietwagen, Bus und Fußwege fragt die App einmal pro Etappe einen freien Routendienst
    // nach Straßen-km und Fahrzeit und merkt sich das Ergebnis (auch offline sichtbar). Ohne Netz
    // oder ohne Antwort bleibt die Schätzung aus der Luftlinie.
    const ROAD_KEY = 'tp_road_routes';
    const ROAD_PROFILE = { 'Mietwagen': 'car', 'Bus': 'car', 'Zu Fuß': 'foot' };
    const ROAD_URL = {
        car: 'https://router.project-osrm.org/route/v1/driving/',
        foot: 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/'
    };
    const roadPending = new Set(), roadFailed = new Set();
    let roadCache = null, roadTimer = 0;
    function roadStore() {
        if (!roadCache) { try { roadCache = JSON.parse(localStorage.getItem(ROAD_KEY) || '{}') || {}; } catch (e) { roadCache = {}; } }
        return roadCache;
    }
    const roadKey = (profile, a, b) => `${profile}:${a.lat.toFixed(4)},${a.lng.toFixed(4)};${b.lat.toFixed(4)},${b.lng.toFixed(4)}`;
    function rerenderSoon() {
        clearTimeout(roadTimer);
        roadTimer = setTimeout(() => {
            try { if (typeof renderPlaces === 'function') renderPlaces(); } catch (e) {}
            try { if (typeof renderDayPlan === 'function') renderDayPlan(); } catch (e) {}
        }, 300);
    }
    async function fetchRoad(profile, a, b, key) {
        roadPending.add(key);
        try {
            const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 12000);
            const r = await fetch(`${ROAD_URL[profile]}${a.lng},${a.lat};${b.lng},${b.lat}?overview=false`, { signal: ctl.signal });
            clearTimeout(tm);
            const d = await r.json();
            const route = d && d.code === 'Ok' && d.routes && d.routes[0];
            if (!route || !(route.distance > 0)) throw new Error('keine Route');
            const store = roadStore();
            store[key] = { km: route.distance / 1000, min: route.duration / 60, at: Date.now() };
            const keys = Object.keys(store);
            if (keys.length > 200) keys.sort((x, y) => store[x].at - store[y].at).slice(0, keys.length - 200).forEach(k => delete store[k]);
            try { localStorage.setItem(ROAD_KEY, JSON.stringify(store)); } catch (e) {}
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
        const key = roadKey(profile, a, b), hit = roadStore()[key];
        if (hit) return hit;
        if (!roadPending.has(key) && !roadFailed.has(key) && (typeof navigator === 'undefined' || navigator.onLine !== false)) fetchRoad(profile, a, b, key);
        return null;
    }
    // Straßenroute in die Schätzung übernehmen: Auto/zu Fuß wie geliefert, Bus etwas langsamer plus Halte.
    function applyRoad(est, label, road) {
        const min = label === 'Bus' ? road.min * 1.3 + 15 : road.min;
        return Object.assign({}, est, { dist: road.km, min, road: true });
    }

    // Alles Nötige zur Etappe Station i → Station i+1.
    function legInfo(i) {
        const from = places[i], to = places[i + 1];
        if (!from || !to) return null;
        const a = endpoint(from), b = endpoint(to);
        const fromName = clean(from.name), toName = clean(to.name);
        const info = { from, to, fromName, toName, a, b, day: computedData[i]?.isoEnd || '', km: null, est: null };
        if (a && b) {
            info.km = distanceKm(a.lat, a.lng, b.lat, b.lng);
            const label = transportMode(to.transport).label;
            info.est = estimateFor(label, a, b, info.km) ||
                (isJapan(a) && isJapan(b) ? estimate(a, b, info.km) : estimateFor('Zug', a, b, info.km));
            info.est.dist = info.est.dist ?? info.km * 1.25;
            const road = roadRoute(label, a, b);
            if (road) info.est = applyRoad(info.est, label, road);
            info.est.gm = info.est.gm || 'transit';
        }
        // Ziel/Start der Route: Hotel-Koordinaten, sonst der Hotelname (Google Maps findet das Hotel),
        // erst ohne Hotel die Stationsmitte – sonst endet die Route irgendwo in der Stadt bzw. Region.
        const where = (pt, p, name) => pt?.hotel ? `${pt.lat},${pt.lng}` : p.hotel ? `${p.hotel}, ${name}` : pt ? `${pt.lat},${pt.lng}` : name;
        info.gmaps = 'https://www.google.com/maps/dir/?api=1&origin=' + encodeURIComponent(where(a, from, fromName)) +
            '&destination=' + encodeURIComponent(where(b, to, toName)) + '&travelmode=' + (info.est ? info.est.gm : 'transit');
        info.japan = (a && b) ? isJapan(a) && isJapan(b) : (typeof tripCountry !== 'string' || !tripCountry || /japan/i.test(tripCountry));
        return info;
    }

    // Symbol der Etappe passend zum gewählten Verkehrsmittel (ohne Auswahl: Zug wie bisher)
    function legIcon(info) {
        const m = transportMode(info.to.transport);
        return m.label ? ico(m.icon, m.fb) : ico('train-simple', '🚆');
    }
    const onRails = info => ['', 'Zug', 'Bus'].includes(transportMode(info.to.transport).label);
    // Mit Abfahrt und Ankunft der Buchung die echte Dauer, sonst die Schätzung.
    function bookedMinutes(t) {
        if (!t || !/^\d{2}:\d{2}$/.test(t.dep || '') || !/^\d{2}:\d{2}$/.test(t.arr || '')) return null;
        const m = s => { const [h, mi] = s.split(':').map(Number); return h * 60 + mi; };
        let d = m(t.arr) - m(t.dep);
        if (d <= 0) d += 1440; // Ankunft am Folgetag
        return d;
    }
    function summaryText(info) {
        if (info.km == null) return 'Distanz unbekannt (keine Koordinaten)';
        const real = bookedMinutes(info.to.transit);
        const ca = info.est.road ? '' : 'ca. ';
        return `${info.est.mode} · ${ca}${fmtKm(info.est.dist)} · ${real != null ? fmtDuration(real) : `${info.est.road && info.est.mode !== 'Bus' ? '' : 'ca. '}${fmtDuration(info.est.min)}`}`;
    }
    // Eingeklappte Zeile: zuerst immer Verkehrsmittel, Entfernung und Dauer, dann kurz die Buchung
    // (Nummer/Fahrzeug und Abfahrt) – alle Einzelheiten stehen beim Aufklappen.
    function lineText(info) {
        const t = info.to.transit;
        const short = t ? [t.train, t.dep ? `ab ${t.dep}` : ''].filter(Boolean).join(' · ') : '';
        return [summaryText(info), short].filter(Boolean).join(' · ');
    }
    // Angaben der gebuchten Verbindung als Liste; Gate heißt bei Flügen "Gate", sonst "Gleis".
    function bookedParts(t) {
        const gateLbl = /^[A-Z]{2} \d/.test(t.train || '') ? 'Gate' : 'Gleis';
        // Abflughafen/Abfahrtsort: reines Kürzel ("NRT") lesbar machen ("Tokyo Narita (NRT)")
        const from = t.from ? (window.bookingRead?.airportLabel && /^[A-Z]{3}$/.test(t.from) ? window.bookingRead.airportLabel(t.from) : t.from) : '';
        return [t.train, from, t.dep ? `ab ${t.dep} Uhr` : '', t.arr ? `an ${t.arr} Uhr` : '', t.terminal ? `Terminal ${t.terminal}` : '',
            t.gate ? `${gateLbl} ${t.gate}` : '', t.seat ? (/^Nr\.\s/.test(t.seat) ? t.seat : `Sitz ${t.seat}`) : ''].filter(Boolean);
    }
    function connectionHtml(t) {
        if (!t) return '';
        const parts = bookedParts(t);
        return `<div class="transit-conn">
                <div class="transit-conn-main">${ico('ticket', '🎫')}<span>${esc(parts.join(' · ') || 'Verbindung')}</span></div>
                ${t.note ? `<div class="transit-conn-note">${esc(t.note)}</div>` : ''}
            </div>`;
    }
    // Gemeinsamer Inhalt für Stationsliste und Tagesplan.
    function bodyHtml(info, idx) {
        const ends = info.km == null ? '' : `${info.a.hotel || info.from.hotel ? 'Hotel' : 'Stationsmitte'} → ${info.b.hotel || info.to.hotel ? 'Hotel' : 'Stationsmitte'}`;
        const basis = info.km == null ? 'Ohne Koordinaten – Google Maps sucht nach den Namen.'
            : info.est.road ? `${ends} · Straßenroute ${esc(fmtKm(info.est.dist))} (OpenStreetMap), Luftlinie ${esc(fmtKm(info.km))}. `
                + (info.est.mode === 'Bus' ? 'Busfahrzeit aus der Autofahrzeit geschätzt (Halte, Umwege).' : 'Fahrzeit ohne Verkehr und Pausen.')
            : `${info.a.hotel || info.from.hotel ? 'Hotel' : 'Stationsmitte'} → ${info.b.hotel || info.to.hotel ? 'Hotel' : 'Stationsmitte'} · Luftlinie ${esc(fmtKm(info.km))} · geschätzt per ${esc(info.est.mode)}${info.est.note ? ` (${esc(info.est.note)})` : ''}${info.km > 900 && info.est.mode !== 'Flug' ? ' · Flug ist ggf. schneller' : ''}. Nur ein grober Richtwert.`;
        const t = info.to.transit;
        // Ebene 1: gebuchte Verbindung, ein Knopf für Transport und Buchung, Anhänge.
        // Ebene 2 („Routen und Richtwert“): Karten-Links und die Erklärung der Schätzung.
        return `
            ${connectionHtml(t)}
            <div class="transit-actions">
                <button type="button" class="transit-link transit-edit" data-i="${idx}">${ico(t ? 'pencil-simple' : 'plus', t ? '✏️' : '+')}<span>${t ? 'Transport und Buchung ändern' : 'Transport und Buchung eintragen'}</span></button>
            </div>
            ${typeof attachHtml === 'function' ? attachHtml('leg:' + info.to.id, transportMode(info.to.transport).label === 'Flug' ? 'ticket' : 'jrpass', `${info.fromName} → ${info.toName}`) : ''}
            <details class="transit-routes">
                <summary>${ico('map-trifold', '🗺')}<span>Routen und Richtwert</span>${ico('caret-down')}</summary>
                <div class="transit-actions">
                    <a class="transit-link" href="${esc(info.gmaps)}" target="_blank" rel="noopener">${ico('map-trifold', '🗺')}<span>${info.est && info.est.gm === 'driving' ? 'Route in Google Maps (Auto)' : info.est && info.est.gm === 'walking' ? 'Route in Google Maps (zu Fuß)' : 'Verbindung in Google Maps (ÖPNV)'}</span></a>
                    ${info.japan && onRails(info) ? `<a class="transit-link" href="https://world.jorudan.co.jp/mln/en/" target="_blank" rel="noopener">${ico('train', '🚄')}<span>Japan Transit Planner (Jorudan)</span></a>
                    <a class="transit-link" href="https://japantravel.navitime.com/en/" target="_blank" rel="noopener">${ico('compass', '🧭')}<span>NAVITIME Japan Travel</span></a>` : ''}
                </div>
                <p class="transit-basis">${basis}</p>
            </details>`;
    }
    function wire(root) {
        root.querySelectorAll('.transit-edit').forEach(b => b.addEventListener('click', () => openEditor(+b.dataset.i)));
    }

    // Stationsliste: aufklappbarer Abschnitt unter dem Transport-Knopf der Etappe.
    function legEl(i) {
        const info = legInfo(i);
        const el = document.createElement('details');
        el.className = 'transit-leg';
        if (!info) return el;
        const key = String(info.to.id);
        el.open = openLegs.has(key);
        el.addEventListener('toggle', () => { el.open ? openLegs.add(key) : openLegs.delete(key); });
        el.innerHTML = `
            <summary>${legIcon(info)}<span class="transit-sum-text"><b>Weiter nach ${esc(info.toName)}</b><small>${esc(lineText(info))}</small></span>${ico('caret-down')}</summary>
            <div class="transit-body">${bodyHtml(info, i)}</div>`;
        wire(el);
        return el;
    }

    // Tagesplan: Block in die Karte des Wechseltags einfügen bzw. eigene Tageskarte anlegen.
    function renderDayPlan(list) {
        list.querySelectorAll('.transit-day, .transit-day-card, .transit-day-section').forEach(n => n.remove());
        const legs = [];
        for (let i = 0; i < places.length - 1; i++) { const info = legInfo(i); if (info && info.day) legs.push({ info, i }); }
        if (!legs.length) return;
        const dayCards = () => [...list.querySelectorAll('.dayplan-card[data-day]')];
        legs.forEach(({ info, i }) => {
            // Eingeklappt: nur Ziel und Abfahrt; Details (Schätzung, Links, Anhänge) nach Tipp.
            const block = document.createElement('details');
            block.className = 'transit-day';
            const key = 'day:' + info.to.id;
            block.open = openLegs.has(key);
            block.addEventListener('toggle', () => { block.open ? openLegs.add(key) : openLegs.delete(key); });
            block.innerHTML = `<summary class="transit-day-title">${legIcon(info)}<span class="transit-sum-text"><b>Weiter nach ${esc(info.toName)}</b><small>${esc(lineText(info))}</small></span>${ico('caret-down')}</summary>${bodyHtml(info, i)}`;
            wire(block);
            const same = dayCards().find(c => c.dataset.day === info.day);
            if (same) { same.querySelector('.dayplan-header')?.after(block); return; }
            const card = document.createElement('div');
            card.className = 'dayplan-card transit-day-card';
            card.dataset.day = info.day;
            card.innerHTML = `<div class="dayplan-header"><h3>${esc(fmtDayLong(info.day))}</h3><span class="dayplan-count">Stationswechsel</span></div>`;
            card.appendChild(block);
            // Auch an Wechseltagen ohne Einträge direkt einen Punkt anlegen (Ort: Zielstation)
            const add = document.createElement('button');
            add.type = 'button'; add.className = 'dayplan-add';
            add.innerHTML = `${ico('plus')}<span>Punkt hinzufügen</span>`;
            add.addEventListener('click', () => window.openPlanModal?.(null, { day: info.day, city: info.toName }));
            card.appendChild(add);
            const cards = dayCards(), later = cards.find(c => c.dataset.day > info.day);
            if (later) later.before(card);
            else if (cards.length) cards[cards.length - 1].after(card);
            else {
                // Noch keine Tageskarten: eigener Abschnitt ganz oben (bzw. nach dem Leer-Hinweis).
                let sec = list.querySelector('.transit-day-section');
                if (!sec) {
                    sec = document.createElement('div'); sec.className = 'dayplan-section transit-day-section';
                    sec.textContent = 'Stationswechsel';
                    const empty = list.querySelector('.empty-acts');
                    empty ? empty.after(sec) : list.prepend(sec);
                }
                sec.after(card);
            }
        });
    }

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
            <h3 id="modal-transit-title">Transport und Buchung</h3>
            <div class="dialog-body">
                <p class="tr-route" id="transit-route"></p>
                <div class="chip-group tr-modes" id="transit-modes" role="radiogroup" aria-label="Transportmittel wählen"></div>
                <div class="form-group"><label for="transit-tdetail">Zusatz zum Transportmittel (optional)</label><input type="text" id="transit-tdetail" maxlength="80" placeholder="z. B. JR Pass, Nachtzug"></div>
                <div class="form-group"><label for="transit-train">Zug</label><input type="text" id="transit-train" maxlength="60" placeholder="z. B. Nozomi 215"></div>
                <div class="form-group"><label for="transit-from">Abfahrt von</label><input type="text" id="transit-from" maxlength="60" placeholder="z. B. Tokyo Station" autocomplete="off"></div>
                <div class="input-row tr-times">
                    <div class="form-group"><label for="transit-dep">Abfahrt</label><input type="time" id="transit-dep"></div>
                    <div class="form-group"><label for="transit-arr">Ankunft</label><input type="time" id="transit-arr"></div>
                </div>
                <p class="form-hint">Mit Ankunftszeit weiß die App, wann du unterwegs bist und wann du angekommen bist.</p>
                <div class="form-group" id="transit-terminal-wrap"><label for="transit-terminal">Terminal</label><input type="text" id="transit-terminal" maxlength="20" placeholder="z. B. 2" autocomplete="off"></div>
                <div class="form-group" id="transit-gate-wrap"><label for="transit-gate">Gate</label><input type="text" id="transit-gate" maxlength="20" placeholder="z. B. 23" autocomplete="off"></div>
                <div class="form-group" id="transit-seat-wrap"><label for="transit-seat">Sitz</label><input type="text" id="transit-seat" maxlength="40" placeholder="z. B. 18K" autocomplete="off"></div>
                <div class="form-group"><label for="transit-note">Notiz</label><textarea id="transit-note" maxlength="200" placeholder="z. B. JR Pass, Sitz reserviert, Umstieg in Nagoya"></textarea></div>
            </div>
            <div class="dialog-actions">
                <button type="button" class="btn" id="transit-save">Speichern</button>
                <button type="button" class="btn btn-danger" id="transit-del">Verbindung entfernen</button>
                <button type="button" class="btn btn-secondary" id="transit-cancel">Abbrechen</button>
            </div>`;
        document.body.appendChild(d);
        d.querySelector('#transit-save').addEventListener('click', save);
        d.querySelector('#transit-del').addEventListener('click', remove);
        d.querySelector('#transit-cancel').addEventListener('click', () => d.close());
        return d;
    }
    // kind: 'leg' (Etappe idx → idx+1), 'arrival' (Anreise nach der ersten Station), 'return' (Rückreise ab der letzten).
    function openEditor(idx, kind = 'leg') {
        editIdx = idx; editKind = kind;
        if (kind === 'leg' && (!places[idx] || !places[idx + 1])) return;
        if (kind !== 'leg' && !places.length) return;
        const d = dialog(), t = bookingOf(kind, idx) || {};
        const route = kind === 'arrival' ? `Anreise nach ${clean(places[0].name)}`
            : kind === 'return' ? `Rückreise ab ${clean(places[places.length - 1].name)}`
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
        const tr = kind === 'arrival' ? arrivalTransport : kind === 'return' ? returnTransport : (places[idx + 1]?.transport || '');
        const v = clean(tr || '');
        return v === 'Ausstehend' ? '' : v;
    }
    function setTransport(kind, idx, value) {
        if (kind === 'arrival') arrivalTransport = value;
        else if (kind === 'return') returnTransport = value;
        else if (places[idx + 1]) places[idx + 1].transport = value || 'Ausstehend';
    }
    function transportLabelFor(kind, idx) { return transportMode(transportOf(kind, idx)).label; }
    // Zusatz hinter dem Transportmittel („Flug · LH 716“ → „LH 716“).
    function transportDetail(cur) {
        const mode = transportMode(cur);
        return cur && mode.label && cur.startsWith(mode.label) ? cur.slice(mode.label.length).replace(/^\s*[·,–-]\s*/, '') : (cur && !mode.label ? cur : '');
    }
    function renderModes(d, kind, idx) {
        const box = d.querySelector('#transit-modes');
        const cur = transportLabelFor(kind, idx);
        box.innerHTML = TRANSPORT_MODES.map(m => {
            const on = cur === m.label;
            return `<button type="button" class="chip${on ? ' active' : ''}" role="radio" aria-checked="${on}" data-mode="${esc(m.label)}">${ico(m.icon, m.fb)} ${esc(m.label)}</button>`;
        }).join('');
        box.querySelectorAll('.chip').forEach(c => c.onclick = () => {
            const wasOn = c.classList.contains('active');
            box.querySelectorAll('.chip').forEach(x => { x.classList.remove('active'); x.setAttribute('aria-checked', 'false'); });
            if (!wasOn) { c.classList.add('active'); c.setAttribute('aria-checked', 'true'); }
            applyLabels(d, wasOn ? '' : c.dataset.mode);
        });
    }
    // Beschriftung der Felder je Verkehrsmittel: Flug und Bahn haben andere Angaben als Bus oder Auto.
    function applyLabels(d, mode) {
        // Flug: Terminal, Gate, Sitz. Bahn: Gleis (Gate-Feld) und Wagen/Sitz. Andere: nur ein Angabenfeld.
        const L = {
            Flug:      { from: 'Abflughafen', from_ph: 'z. B. Tokyo Narita (NRT)', train: 'Flugnummer', train_ph: 'z. B. LH 716', dep: 'Abflug', arr: 'Landung', gate: 'Gate', gate_ph: 'z. B. 23', terminal: true, seat: 'Sitz', seat_ph: 'z. B. 18K' },
            Bus:       { from: 'Abfahrt von', from_ph: 'z. B. Busterminal Shinjuku', train: 'Linie / Verbindung', train_ph: 'z. B. Bus Nr. 12', dep: 'Abfahrt', seat: 'Haltestelle · Sitz', seat_ph: 'z. B. Shinjuku Bahnhof · Sitz 4' },
            Fähre:     { from: 'Hafen', from_ph: 'z. B. Hafen Kagoshima', train: 'Schiff / Verbindung', train_ph: 'z. B. Ferry Sea Star', dep: 'Abfahrt', seat: 'Terminal · Kabine', seat_ph: 'z. B. Terminal 1 · Kabine 210' },
            Mietwagen: { from: 'Abholort', from_ph: 'z. B. Shin-Osaka', train: 'Abholung / Fahrzeug', train_ph: 'z. B. Toyota Aqua', dep: 'Abholzeit', arr: 'Ankunft am Ziel', seat: 'Station · Buchungsnr.', seat_ph: 'z. B. Shin-Osaka · 12345' },
            default:   { from: 'Abfahrtsbahnhof', from_ph: 'z. B. Tokyo Station', train: 'Zug', train_ph: 'z. B. Nozomi 215', dep: 'Abfahrt', gate: 'Gleis', gate_ph: 'z. B. 14', seat: 'Wagen / Sitz', seat_ph: 'z. B. 7 · 12A' }
        };
        const x = L[mode] || L.default;
        d.querySelector('#transit-terminal-wrap').hidden = !x.terminal;
        d.querySelector('#transit-gate-wrap').hidden = !x.gate;
        const set = (id, text, ph) => {
            const lab = d.querySelector(`label[for="${id}"]`), inp = d.querySelector('#' + id);
            if (lab && text) lab.textContent = text;
            if (inp && ph !== undefined) inp.placeholder = ph;
        };
        set('transit-from', x.from, x.from_ph);
        set('transit-train', x.train, x.train_ph);
        set('transit-dep', x.dep);
        set('transit-arr', x.arr || 'Ankunft');
        set('transit-seat', x.seat, x.seat_ph);
        set('transit-gate', x.gate, x.gate_ph);
    }
    function save() {
        const d = dialog();
        const kind = editKind;
        if (kind === 'leg' && !places[editIdx + 1]) { d.close(); return; }
        const previous = bookingOf(kind, editIdx);
        const leg = kind === 'leg' ? places[editIdx + 1] : null;
        const wasOpen = leg && openLegs.has(String(leg.id));
        const v = id => d.querySelector(id).value;
        const prevTransport = transportOf(kind, editIdx);
        const mode = d.querySelector('#transit-modes .chip.active')?.dataset.mode || '';
        const tdetail = v('#transit-tdetail').trim().slice(0, 80);
        setTransport(kind, editIdx, [mode, tdetail].filter(Boolean).join(' · '));
        setBooking(kind, editIdx, normTransit({ train: v('#transit-train'), dep: v('#transit-dep'), arr: v('#transit-arr'), from: v('#transit-from'), terminal: v('#transit-terminal'),
            gate: v('#transit-gate'), seat: v('#transit-seat'), note: v('#transit-note') }));
        if (leg) openLegs.add(String(leg.id));
        const current = bookingOf(kind, editIdx);
        if (!saveData()) {
            setBooking(kind, editIdx, previous);
            setTransport(kind, editIdx, prevTransport);
            if (leg) { if (wasOpen) openLegs.add(String(leg.id)); else openLegs.delete(String(leg.id)); }
            return;
        }
        d.close(); haptic();
        showToast(current ? 'Transport und Buchung gespeichert.' : 'Gespeichert. Keine Buchung hinterlegt.');
    }
    function remove() {
        const d = dialog(), kind = editKind;
        d.close();
        const prev = bookingOf(kind, editIdx);
        if (!prev) return;
        setBooking(kind, editIdx, null); haptic();
        saveData();
        showUndoToast('Verbindung entfernt.', () => { setBooking(kind, editIdx, prev); saveData(); });
    }

    window.transit = { legEl, renderDayPlan, legInfo, openEditor, bookingOf, connectionHtml };
    // Skript lädt nach app.js – evtl. schon gerenderte Listen einmal nachziehen.
    if (typeof places !== 'undefined' && places.length) {
        try { window.renderPlaces?.(); window.renderDayPlan?.(); } catch (e) { console.warn('transit:', e); }
    }
})();
