// ─── PASST DER TAG? ─────────────────────────────────────────────────────────
// Rechnet mit geschätzten Aufenthalten und Wegen im Hintergrund mit und meldet sich nur, wenn etwas nicht aufgeht:
// der Tag ist zu voll, oder ein Ziel im Freien läge erst nach Sonnenuntergang. Uhrzeiten zeigt der Tagesplan nicht.
(function () {
  'use strict';
  const DAY_START = 9 * 60; // Min. seit Mitternacht
  const DAY_END = 21 * 60; // später zurück gilt als zu voll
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
  const keyOf = (e) => `${e.kind}|${e.id}`;
  function compute(day) {
    const open = dayEntries(day).filter((e) => !e.done);
    if (day < todayISO() || !open.some((e) => geo(e.ref))) return null;
    const now = new Date();
    const today = day === todayISO();
    let t = today ? Math.max(DAY_START, now.getHours() * 60 + now.getMinutes()) : DAY_START;
    const home = window.leave?.stay(day) || null;
    let pos = (today && window.leave?.here()) || home;
    const way = (from, to) =>
      geo(from) && geo(to) ? (window.leave?.travel(from, to, day)?.min ?? 0) : 0;
    const rows = new Map();
    for (const e of open) {
      const at = t + way(pos, e.ref);
      t = at + autoStay(e);
      rows.set(keyOf(e), { at, end: t });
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
    const back = t + (way(pos, goal) || (next && window.transit?.legInfo?.(leg)?.est?.min) || 0);
    const sun = sunsetMin(day, open.find((e) => geo(e.ref)).ref);
    if (sun != null)
      open.forEach((e) => {
        const r = rows.get(keyOf(e));
        if (openAir(e) && r.at > sun - 10) r.dark = true;
      });
    // Ein einzelnes Ziel ist nie „zu voll“ – auch nicht, wenn man abends auf den Plan schaut
    return { rows, back, leg: !!next, full: back > DAY_END && open.length > 1 };
  }

  // ── Anzeige ──
  let cur = null; // zuletzt gerechneter Tag: cardHtml rechnet, die Zeilen danach lesen nur
  function cardHtml(day) {
    let r = null;
    try {
      r = compute(day);
    } catch (e) {
      softErr(e, 'Tag durchrechnen');
    }
    cur = r && { day, ...r };
    if (!r?.full) return '';
    return `<div class="dc-line is-bad" role="note">${icon('warning', '⚠️')}<span>${esc(_t(r.leg ? 'daycheck.zuVollWechsel' : 'daycheck.zuVoll'))}</span></div>`;
  }
  function rowWarn(e) {
    if (!cur || cur.day !== e.ref.day || !cur.rows.get(keyOf(e))?.dark) return '';
    const text = _t('daycheck.dunkel');
    return `<div class="oh-line"><button type="button" class="oh-warn oh-lvl-warn" data-id="${esc(String(e.id))}" data-click="openActDayPicker(+this.dataset.id)" aria-label="${esc(text)}"><i class="ph ph-moon" aria-hidden="true"></i><span>${esc(text)}</span></button></div>`;
  }

  window.dayCheck = { cardHtml, rowWarn, compute };
  if (places.length) renderDayPlan(); // Skript lädt nach app.js
})();
