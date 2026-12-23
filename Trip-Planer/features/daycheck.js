// ─── PASST DER TAG? ─────────────────────────────────────────────────────────
// Rechnet den gewählten Tag im Tagesplan durch: Start an der Unterkunft (ab 9 Uhr, heute ab jetzt), Wege aus
// features/leave.js (mit Mietwagen über Straßen), Aufenthalt je Ziel. Daraus entstehen ungefähre Ankunftszeiten
// und Hinweise: feste Uhrzeit nicht zu schaffen, Tag zu voll, Ziel im Freien erst nach Sonnenuntergang.
// Alles sind Schätzungen („ca.“); am Plan selbst ändert die App hier nichts.
(function () {
  'use strict';
  const DAY_START = 9 * 60; // Min. seit Mitternacht
  const DAY_END = 21 * 60; // später zurück gilt als zu voll (außer der letzte Termin hat eine feste Uhrzeit)
  const LATE_OK = 10; // so viele Minuten Verspätung sind bei einer Schätzung noch kein Hinweis
  const icon = (n, fb) => (typeof ico === 'function' ? ico(n, fb) : fb);
  const geo = (r) => Number.isFinite(r?.lat) && Number.isFinite(r?.lng);

  // ── Aufenthalt ──
  const STAYS = [15, 30, 45, 60, 90, 120, 180, 240, 360];
  const LONG = /museum|museo|musée|zoo\b|aquarium|freizeitpark|theme park|disney|skigebiet|ski resort|onsen|therme|美術館|博物館|動物園|水族館|温泉/i; // prettier-ignore
  const SHORT = /wasserfall|falls?\b|baum|tree|aussicht|view|denkmal|statue|monument|brücke|bridge|teich|pond|brunnen|fountain|滝|橋|展望/i; // prettier-ignore
  const textOf = (e) => (e.kind === 'act' ? `${e.ref.title} ${e.ref.titleDe || ''}` : e.ref.text);
  function autoStay(e) {
    if (e.kind !== 'act') return 30;
    if (e.ref.type === '🍣 Restaurant') return 60;
    if (e.ref.type === '🛍️ Shopping') return 45;
    const n = textOf(e);
    return LONG.test(n) ? 120 : SHORT.test(n) ? 30 : 60;
  }
  const stayOf = (e) => e.ref.stayMin || autoStay(e);
  function stayOptions(cur, auto) {
    const opt = (v, t) =>
      `<option value="${v}"${(cur || 0) === v ? ' selected' : ''}>${esc(t)}</option>`;
    const list = cur && !STAYS.includes(cur) ? [...STAYS, cur].sort((x, y) => x - y) : STAYS;
    return (
      opt(0, _t('daycheck.automatisch', { d: durText(auto) })) +
      list.map((m) => opt(m, durText(m))).join('')
    );
  }
  const durText = (m) =>
    m < 60
      ? _t('transit.misc.minuten', { m })
      : _t('transit.misc.stunden', { h: Math.floor(m / 60) }) +
        (m % 60 ? ' ' + _t('transit.misc.minuten', { m: m % 60 }) : '');

  // ── Sonnenuntergang ──
  // Zeitzone am Ort: aus der Wettervorhersage, sonst aus dem Reiseland, wenn es nur eine hat. Ohne sichere
  // Zeitzone gibt es keinen Hinweis – eine Stunde daneben wäre schlimmer als keiner.
  function zoneOf(p) {
    const z = window.weatherFeature?.zoneAt?.(p);
    if (z) return z;
    const cc = COUNTRY_LANG[tripCountry]?.cc;
    if (!cc || typeof Intl.Locale !== 'function') return '';
    try {
      const l = new Intl.Locale('und', { region: cc.toUpperCase() });
      const list = l.getTimeZones?.() || l.timeZones || [];
      return list.length === 1 ? list[0] : '';
    } catch (e) {
      softErr(e, 'Zeitzone');
      return '';
    }
  }
  // Näherung nach NOAA (auf etwa zwei Minuten genau), als Zeitstempel; null bei Polartag und Polarnacht
  function sunset(day, lat, lng) {
    const rad = Math.PI / 180;
    const noon = Date.parse(`${day}T12:00:00Z`) - (lng / 15) * 36e5;
    const n = (noon - Date.UTC(2000, 0, 1, 12)) / 864e5;
    const g = (357.529 + 0.98560028 * n) * rad;
    const q = 280.459 + 0.98564736 * n;
    const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
    const tilt = 23.439 * rad;
    const dec = Math.asin(Math.sin(tilt) * Math.sin(L));
    const ra = Math.atan2(Math.cos(tilt) * Math.sin(L), Math.cos(L)) / rad;
    const eqTime = ((((q - ra) % 360) + 540) % 360) - 180; // Grad: Sonne gegen mittlere Zeit
    const cosH =
      (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(dec)) /
      (Math.cos(lat * rad) * Math.cos(dec));
    if (!(cosH > -1 && cosH < 1)) return null;
    return noon + ((Math.acos(cosH) / rad - eqTime) / 15) * 36e5;
  }
  function sunsetMin(day, p) {
    const tz = zoneOf(p),
      t = tz ? sunset(day, p.lat, p.lng) : null;
    if (!t) return null;
    try {
      const s = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }).format(t); // prettier-ignore
      return +s.slice(0, 2) * 60 + +s.slice(3, 5);
    } catch (e) {
      softErr(e, 'Zeitzone');
      return null;
    }
  }
  // Ziel im Freien, das man bei Tageslicht sehen will? Abendziele (Beleuchtung, Nachtblick) zählen nicht.
  const NIGHT = /illumin|licht|light|nacht|night|abend|evening|sternwarte|stargaz|markt|market|bar\b|夜|イルミ/i; // prettier-ignore
  const INSIDE = /museum|museo|musée|galerie|gallery|aquarium|onsen|therme|theater|kino|cinema|station|bahnhof|halle|\bhall\b|mall|center|centre|brauerei|brewery|美術館|博物館|水族館|温泉|駅/i; // prettier-ignore
  const OPEN_AIR = /park|garten|garden|wasserfall|falls?\b|baum|tree|aussicht|view|see\b|lake|teich|pond|strand|beach|küste|coast|berg|mount|schlucht|gorge|kap\b|cape|insel|island|wander|trail|wald|forest|farm|feld|field|zoo\b|公園|庭園|滝|湖|池|岬|山|海岸|展望|動物園/i; // prettier-ignore
  function openAir(e) {
    if (e.kind !== 'act') return false;
    const n = textOf(e);
    if (e.ref.type === '🍣 Restaurant' || e.ref.type === '🛍️ Shopping') return false;
    return !NIGHT.test(n) && !INSIDE.test(n) && (e.ref.type === '🏔️ Ausflug' || OPEN_AIR.test(n));
  }

  // ── Tag durchrechnen ──
  const minutes = (t) => (isHHMM(t) ? +t.slice(0, 2) * 60 + +t.slice(3) : null);
  const keyOf = (e) => `${e.kind}|${e.id}`;
  function compute(day) {
    const open = dayEntries(day).filter((e) => !e.done);
    if (day < todayISO() || !open.some((e) => geo(e.ref))) return null;
    const now = new Date();
    const today = day === todayISO();
    let t = today ? Math.max(DAY_START, now.getHours() * 60 + now.getMinutes()) : DAY_START;
    const home = window.leave?.stay(day) || null;
    let pos = (today && window.leave?.here()) || home,
      travel = 0,
      gaps = 0;
    const way = (from, to) => {
      if (!geo(from) || !geo(to)) return null;
      return window.leave?.travel(from, to, day)?.min ?? null;
    };
    // Feste Uhrzeiten gelten; Punkte ohne Uhrzeit kommen davor, solange die Zeit reicht
    const timed = open
      .filter((e) => minutes(entryTime(e)) != null)
      .sort((x, y) => minutes(entryTime(x)) - minutes(entryTime(y)));
    const free = open.filter((e) => minutes(entryTime(e)) == null);
    const rows = new Map(),
      late = [];
    let first = null,
      lastFixed = false;
    while (timed.length || free.length) {
      let e = free[0];
      if (timed.length) {
        const T = timed[0],
          fits =
            e &&
            t + (way(pos, e.ref) || 0) + stayOf(e) + (way(geo(e.ref) ? e.ref : pos, T.ref) || 0) <=
              minutes(entryTime(T)) + LATE_OK;
        if (!fits) e = T;
      }
      (e === timed[0] ? timed : free).shift();
      const fix = minutes(entryTime(e)),
        w = geo(e.ref) ? way(pos, e.ref) : 0;
      if (w == null) gaps++;
      travel += w || 0;
      const arrive = t + (w || 0);
      let start = arrive;
      if (first == null) {
        // Vor dem ersten festen Termin geht man passend los; nur heute kann es dafür schon zu spät sein
        first = fix != null ? Math.max(today ? t : 0, fix - (w || 0)) : t;
        if (fix != null) start = first + (w || 0);
      } else if (fix != null) start = Math.max(fix, arrive);
      if (fix != null && start > fix + LATE_OK) late.push({ e, arrive: start });
      t = start + stayOf(e);
      rows.set(keyOf(e), { at: start, end: t, fix });
      lastFixed = fix != null;
      if (geo(e.ref)) pos = e.ref;
    }
    // Zurück zur Unterkunft, am Wechseltag weiter zur nächsten
    const leg = computedData.findIndex((c, i) => c && c.isoEnd === day && places[i + 1]);
    const next = leg >= 0 ? places[leg + 1] : null;
    const goal = next
      ? geo({ lat: next.hotelLat, lng: next.hotelLng })
        ? { lat: next.hotelLat, lng: next.hotelLng }
        : next
      : home;
    let backWay = way(pos, goal);
    if (backWay == null && next) backWay = window.transit?.legInfo?.(leg)?.est?.min ?? null;
    if (geo(goal) && geo(pos) && backWay == null && distanceKm(pos.lat, pos.lng, goal.lat, goal.lng) > 0.2) gaps++; // prettier-ignore
    travel += backWay || 0;
    const back = t + (backWay || 0);
    const spot = open.find((e) => geo(e.ref)).ref;
    const sun = sunsetMin(day, spot);
    if (sun != null)
      open.forEach((e) => {
        const r = rows.get(keyOf(e));
        if (openAir(e) && r.at > sun - 10) r.dark = true;
      });
    return {
      rows,
      late,
      first,
      back,
      travel,
      gaps,
      sun,
      leg: !!next,
      full: back > DAY_END && !lastFixed,
    };
  }

  // ── Anzeige ──
  let cur = null; // zuletzt gerechneter Tag: cardHtml rechnet, die Zeilen danach lesen nur
  const clock = (m) => {
    const r = ((Math.round(m / 5) * 5) % 1440 + 1440) % 1440; // prettier-ignore
    return `${String(Math.floor(r / 60)).padStart(2, '0')}:${String(r % 60).padStart(2, '0')}`;
  };
  const exact = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; // prettier-ignore
  const nameOf = (e) => (e.kind === 'act' ? actTitle(e.ref) : e.ref.text);
  function cardHtml(day) {
    let r = null;
    try {
      r = compute(day);
    } catch (e) {
      softErr(e, 'Tag durchrechnen');
    }
    cur = r && { day, ...r };
    if (!r) return '';
    const bad = r.late.length > 0 || r.full;
    const bits = [];
    if (r.late.length) {
      const { e, arrive } = r.late[0];
      bits.push(_t('daycheck.zuSpaet', { name: nameOf(e), time: entryTime(e), at: clock(arrive) }));
    } else if (r.full)
      bits.push(_t(r.leg ? 'daycheck.zuVollWechsel' : 'daycheck.zuVoll', { at: r.back >= 1440 ? _t('daycheck.mitternacht') : clock(r.back) })); // prettier-ignore
    else
      bits.push(_t(r.leg ? 'daycheck.passtWechsel' : 'daycheck.passt', { from: clock(r.first), to: clock(r.back) })); // prettier-ignore
    if (!bad && r.travel) bits.push(_t('daycheck.unterwegs', { d: durText(Math.round(r.travel / 5) * 5) })); // prettier-ignore
    if (r.gaps) bits.push(_t('daycheck.wegUnbekannt'));
    if (r.sun != null) bits.push(_t('daycheck.sonne', { t: exact(r.sun) }));
    return `<div class="dc-line${bad ? ' is-bad' : ''}" role="note">${icon(bad ? 'warning' : 'clock', '🕒')}<span>${esc(bits.join(' · '))}</span></div>`;
  }
  const rowOf = (e) => (cur && cur.day === e.ref.day && cur.rows.get(keyOf(e))) || null;
  // „ca. 10:40 – 11:40“ hinter der Art des Ziels
  function rowText(e) {
    const r = rowOf(e);
    if (!r) return '';
    return r.fix != null
      ? _t('daycheck.bis', { t: clock(r.end) })
      : _t('daycheck.zeitraum', { from: clock(r.at), to: clock(r.end) });
  }
  function rowWarn(e) {
    const r = rowOf(e);
    if (!r?.dark) return '';
    const text = _t('daycheck.dunkel', { t: exact(cur.sun) });
    return `<div class="oh-line"><button type="button" class="oh-warn oh-lvl-warn" data-id="${esc(String(e.id))}" data-click="openActDayPicker(+this.dataset.id)" aria-label="${esc(text)}"><i class="ph ph-moon" aria-hidden="true"></i><span>${esc(text)}</span></button></div>`;
  }

  window.dayCheck = { cardHtml, rowText, rowWarn, stayOptions, autoStay, compute };
  if (places.length) renderDayPlan(); // Skript lädt nach app.js
})();
