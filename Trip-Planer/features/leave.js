// ─── JETZT LOSGEHEN ─────────────────────────────────────────────────────────
// Wann muss ich aufbrechen, um rechtzeitig da zu sein? Für jeden Punkt mit Ort im Tagesplan: Weg vom vorherigen
// Termin, vom eigenen Standort oder von der Unterkunft. Ohne Abfrage ist das eine Schätzung aus der Luftlinie
// (immer mit „ca.“). Tippt man auf die Zeile, sucht die App echte Verbindungen (features/connections.js); wählt
// man eine, gilt deren Zeit – auf der Startseite, im Tagesplan und für die Benachrichtigung (reminders.js).
(function () {
  'use strict';
  const KEY = 'tp_leave'; // gewählte Verbindungen: { "act|12|2026-12-22|14:00": { t, tz, line } }
  const BUFFER = 5; // Min. Puffer der Schätzung
  const THERE_KM = 0.15; // so nah gilt man als angekommen
  const FAR_KM = 150; // weiter weg ist jede Schätzung geraten
  const icon = (n, fb) => (typeof ico === 'function' ? ico(n, fb) : fb);
  const geo = (r) => Number.isFinite(r?.lat) && Number.isFinite(r?.lng);

  // Minuten für die Luftlinie km, auf 5 Min. aufgerundet; null = zu weit
  function estimate(km) {
    if (!(km >= THERE_KM) || km > FAR_KM) return null;
    const up = (m) => Math.ceil(m / 5) * 5;
    if (km <= 1.5) return { min: up(((km * 1.3) / 4.6) * 60), walk: true };
    if (km <= 30) return { min: up(12 + ((km * 1.3) / 20) * 60), walk: false };
    return { min: up(25 + ((km * 1.3) / 60) * 60), walk: false };
  }
  // Mit dem Auto: Fahrzeit über echte Straßen (features/transit.js), bis sie da ist die Luftlinie. Kurze Wege zu Fuß.
  const CAR_KM = 400;
  const PARK = 5; // Min. zum Ein- und Ausparken
  function byCar(from, to, km) {
    if (km > CAR_KM) return null;
    const foot = estimate(Math.min(km, FAR_KM));
    if (!foot || (foot.walk && km <= 1)) return foot;
    // Eigener Standort nur grob (ca. 1 km): schont den Routendienst und verrät ihm nicht die genaue Position
    const a = from.name
      ? from
      : { lat: Math.round(from.lat * 100) / 100, lng: Math.round(from.lng * 100) / 100 };
    const road = window.transit?.roadByCar?.(a, to);
    const min = road ? road.min : ((km * 1.35) / (km <= 8 ? 25 : 45)) * 60;
    return { min: Math.ceil((min + PARK) / 5) * 5, walk: false, car: true, road: !!road };
  }
  // Weg zwischen zwei Orten an einem Tag: { min, walk, car } oder null (schon da oder zu weit)
  function travel(from, to, day) {
    const km = distanceKm(from.lat, from.lng, to.lat, to.lng);
    if (km < THERE_KM) return { min: 0, walk: true };
    return carDay(day) ? byCar(from, to, km) : estimate(km);
  }
  // Eigener Standort als Startpunkt (nur sinnvoll, wenn man wirklich in der Nähe der Station ist)
  function here() {
    const home = stay(todayISO());
    if (!geo(userLocation) || !home) return null;
    if (distanceKm(userLocation.lat, userLocation.lng, home.lat, home.lng) > FAR_KM) return null;
    return { lat: userLocation.lat, lng: userLocation.lng, name: '' };
  }
  const carDay = (day) => !!window.transit?.carDay?.(day);
  function stay(day) {
    const i = computedData.findIndex((c) => c && c.isoStart < day && day <= c.isoEnd);
    const p = places[i >= 0 ? i : computedData.findIndex((c) => c && c.isoStart === day)];
    if (!p) return null;
    const hotel = Number.isFinite(p.hotelLat) && Number.isFinite(p.hotelLng);
    const at = hotel ? { lat: p.hotelLat, lng: p.hotelLng } : { lat: p.lat, lng: p.lng };
    if (!geo(at)) return null;
    return { ...at, name: hotel ? _t('leave.unterkunft') : clean(String(p.name)) };
  }
  const same = (x, y) => x.kind === y.kind && String(x.id) === String(y.id);
  const nameOf = (e) => (e.kind === 'act' ? actTitle(e.ref) : e.ref.text);
  const at = (e) => {
    const r = e.ref;
    return geo(r) ? { lat: r.lat, lng: r.lng, name: nameOf(e) } : null;
  };
  // Startpunkt: für den nächsten Punkt von heute der eigene Standort, sonst der Termin davor, sonst die Unterkunft
  function origin(e, day, list) {
    const next = day === todayISO() ? homeNextEntry() : null;
    if (next && same(next, e) && geo(userLocation))
      return { lat: userLocation.lat, lng: userLocation.lng, name: '' };
    const time = entryTime(e);
    const before = isHHMM(time)
      ? list
          .filter((x) => isHHMM(entryTime(x)) && entryTime(x) < time && geo(x.ref))
          .sort((x, y) => (entryTime(x) < entryTime(y) ? 1 : -1))
      : list
          .slice(
            0,
            Math.max(
              0,
              list.findIndex((x) => same(x, e)),
            ),
          )
          .filter((x) => geo(x.ref))
          .reverse();
    return before.length ? at(before[0]) : stay(day);
  }

  const keyOf = (e, day) => `${e.kind}|${e.id}|${day}|${entryTime(e) || ''}`;
  const chosen = () => readJsonKey(KEY, isObj, {});
  function choose(key, val) {
    const all = chosen(),
      min = Date.now() - 2 * 864e5;
    Object.keys(all).forEach((k) => {
      if (!(Number(all[k]?.t) > min)) delete all[k];
    });
    if (val) all[key] = val;
    else delete all[key];
    writeJson(KEY, all);
  }

  // Alles zur Anreise zu einem Punkt – oder null (erledigt, ohne Ort, vorbei, schon da, zu weit)
  function plan(e, day) {
    const to = at(e);
    if (!to || e.done || day < todayISO()) return null;
    const from = origin(e, day, dayEntries(day));
    if (!from) return null;
    const km = distanceKm(from.lat, from.lng, to.lat, to.lng);
    const est = carDay(day) ? byCar(from, to, km) : estimate(km);
    if (!est) return null;
    const time = isHHMM(entryTime(e)) ? entryTime(e) : '';
    const due = time ? atTime(day, time) : 0;
    if (due && due < Date.now()) return null;
    // Mit dem Auto gibt es keine Zugverbindung zu wählen
    const pick = est.car ? null : chosen()[keyOf(e, day)];
    // Ohne Uhrzeit verfällt die Wahl, wenn die Verbindung längst weg ist
    const exact = Number.isFinite(pick?.t) && (!!due || pick.t > Date.now() - 30 * 60000);
    return {
      from,
      to,
      day,
      time,
      ...est,
      exact,
      tz: exact && typeof pick.tz === 'string' ? pick.tz : '',
      line: exact ? clean(String(pick.line || '')) : '',
      leave: exact ? pick.t : due ? due - (est.min + BUFFER) * 60000 : 0,
    };
  }
  const hhmm = (t) => {
    const d = new Date(t);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  // Gewählte Verbindung in Ortszeit – auch wenn das Handy beim Planen zu Hause noch anders geht
  const clockOf = (p) => (p.tz ? window.connections.clock(p.leave, p.tz) : hhmm(p.leave));
  const durText = (m) =>
    m < 60
      ? _t('transit.misc.minuten', { m })
      : _t('transit.misc.stunden', { h: Math.floor(m / 60) }) +
        (m % 60 ? ' ' + _t('transit.misc.minuten', { m: m % 60 }) : '');
  const wayText = (p) =>
    p.exact
      ? p.line || _t('leave.verbindung')
      : _t(p.car ? 'leave.wegAuto' : p.walk ? 'leave.wegZuFuss' : 'leave.weg', {
          d: durText(p.min),
        });
  const wayIcon = (p) =>
    p.car
      ? icon('car', '🚗')
      : icon(p.walk && !p.exact ? 'person-simple-walk' : 'train-simple', '🚆');
  const goText = (p) =>
    p.leave <= Date.now()
      ? _t('leave.jetzt')
      : _t(p.exact ? 'leave.los' : 'leave.losCa', { t: clockOf(p) });
  const attrs = (e, day) =>
    `data-leave data-kind="${esc(e.kind)}" data-id="${esc(String(e.id))}" data-day="${esc(day)}"`;

  // Startseite: große Zeile unter dem nächsten Punkt
  function homeHtml(e) {
    const day = todayISO(),
      p = plan(e, day);
    if (!p) return '';
    const from = p.exact
      ? ''
      : p.from.name
        ? _t('leave.ab', { name: p.from.name })
        : _t('leave.abHier');
    const now = p.leave && p.leave <= Date.now();
    return `<button type="button" class="lv-home${now ? ' is-now' : ''}" ${attrs(e, day)}>
      ${wayIcon(p)}
      <span><b>${esc(p.leave ? goText(p) : wayText(p))}</b><small>${esc([p.leave ? wayText(p) : '', from].filter(Boolean).join(' '))}</small></span>
      ${icon('caret-right', '›')}</button>`;
  }
  // Tagesplan: eine leise Zeile im Eintrag
  function rowHtml(e, day) {
    const p = plan(e, day);
    if (!p) return '';
    return `<button type="button" class="lv-row" ${attrs(e, day)}>${wayIcon(p)}<span>${esc([wayText(p), p.leave ? goText(p) : ''].filter(Boolean).join(' · '))}</span></button>`;
  }
  // Benachrichtigungen für heute und die nächsten zwei Tage
  function events() {
    const out = [];
    for (let i = 0; i < 3; i++) {
      const d = new Date();
      d.setDate(d.getDate() + i);
      const day = localISO(d);
      dayEntries(day).forEach((e) => {
        const p = plan(e, day);
        if (!p?.leave) return;
        out.push({
          key: `go|${keyOf(e, day)}`,
          kind: 'go',
          icon: p.car ? 'car' : 'person-simple-walk',
          text: _t(p.exact ? 'leave.erinnerung' : 'leave.erinnerungCa', {
            t: clockOf(p),
            name: nameOf(e),
            time: p.time || _t('leave.ohneZeit'),
            way: wayText(p),
          }),
          showFrom: 0, // kein Banner: Die Startseite zeigt den Aufbruch schon beim nächsten Punkt
          showTo: 0,
          notifyFrom: p.leave - 10 * 60000,
          notifyTo: p.leave + 10 * 60000,
        });
      });
    }
    return out;
  }

  // ── Dialog: echte Verbindungen zu diesem Punkt ──
  let cur = null; // { e, day, plan, status, list, prev, next }
  let run = 0;
  function dialog() {
    let d = document.getElementById('modal-leave');
    if (d) return d;
    d = document.createElement('dialog');
    d.id = 'modal-leave';
    d.setAttribute('aria-labelledby', 'leave-title');
    d.innerHTML = `<h3 id="leave-title"></h3><div class="dialog-body tc" id="leave-body"></div>
      <div class="dialog-actions" id="leave-actions"></div>`;
    d.addEventListener('close', () => {
      cur = null;
      run++;
    });
    document.getElementById('app').appendChild(d);
    return d;
  }
  async function load(cursor = '') {
    const me = ++run,
      c = cur;
    c.status = 'load';
    paint();
    try {
      const res = await window.connections.find({
        a: c.plan.from,
        b: c.plan.to,
        day: c.day,
        time: c.plan.time,
        cursor,
      });
      if (me !== run) return;
      Object.assign(c, res, { status: 'ok' });
      // Beim Blättern können spätere Fahrten dabei sein, die zu spät ankommen
      if (res.target) c.list = res.list.filter((x) => x.there <= res.target);
    } catch (err) {
      if (me !== run) return;
      softErr(err, 'Verbindungen (Tagesplan)');
      c.status = 'fail';
    }
    paint();
  }
  function paint() {
    const d = dialog(),
      { e, day, plan: p, status, list = [] } = cur;
    const C = window.connections;
    const key = keyOf(e, day),
      pick = chosen()[key];
    const btn = (act, ic, label, cls = 'transit-link') =>
      `<button type="button" class="${cls}" data-lv="${act}"${status === 'load' ? ' disabled' : ''}>${ic}<span>${esc(label)}</span></button>`;
    d.querySelector('#leave-title').textContent = nameOf(e);
    const intro = [
      p.from.name ? _t('leave.ab', { name: p.from.name }) : _t('leave.abHier'),
      p.time ? _t('leave.bis', { t: p.time }) : '',
    ];
    const msg = p.car
      ? ''
      : status === 'load'
        ? 'laedt'
        : status === 'fail'
          ? 'fehler'
          : list.length
            ? ''
            : 'keine';
    const rows = list
      .map((c, i) => {
        const on = pick?.t === c.leave;
        return C.rowHtml(
          c,
          day,
          `<button type="button" class="transit-link lv-pick" data-lv-i="${i}" aria-pressed="${on}">${icon(on ? 'check' : 'bell', '🔔')}<span>${esc(_t(on ? 'leave.gewaehlt' : 'leave.waehlen', { t: C.clock(c.leave, c.depTz) }))}</span></button>`,
        );
      })
      .join('');
    d.querySelector('#leave-body').innerHTML =
      `<p class="transit-basis">${esc(intro.filter(Boolean).join(' · '))}</p>
      <p class="transit-basis">${esc(_t(p.car ? (p.road ? 'leave.fahrzeitAuto' : 'leave.schaetzungAuto') : p.walk ? 'leave.schaetzungZuFuss' : 'leave.schaetzung', { d: durText(p.min) }))}</p>
      ${rows ? `<ul class="tc-list">${rows}</ul>` : ''}
      ${msg ? `<p class="transit-basis" role="status">${_t('connections.' + msg)}</p>` : ''}
      ${status === 'fail' ? btn('again', icon('arrow-clockwise', '↻'), _t('connections.nochmal')) : ''}
      ${list.length ? `<div class="tc-page">${cur.prev ? btn('prev', icon('caret-left', '‹'), _t('connections.frueher')) : ''}${cur.next && !p.time ? btn('next', icon('caret-right', '›'), _t('connections.spaeter')) : ''}</div>` : ''}
      ${p.car ? '' : `<p class="transit-basis">${_t('connections.hinweis')} <a href="${C.SOURCES}" target="_blank" rel="noopener">${_t('connections.quelle')}</a></p>`}`;
    d.querySelector('#leave-actions').innerHTML =
      `<button type="button" class="btn" data-kind="${esc(e.kind)}" data-id="${esc(String(e.id))}" data-click="navToDayEntry(this.dataset.kind, +this.dataset.id)">${icon('navigation-arrow', '➤')} Google Maps</button>
      <button type="button" class="btn btn-secondary" data-click="closeDialog(this)">${_t('leave.schliessen')}</button>`;
  }
  function refresh() {
    renderDayPlan();
    renderHome(); // plant auch die Benachrichtigungen neu
  }
  document.addEventListener('click', (ev) => {
    const open = ev.target.closest?.('[data-leave]');
    if (open) {
      const { kind, id, day } = open.dataset;
      const e = dayEntries(day).find((x) => x.kind === kind && String(x.id) === id);
      const p = e && plan(e, day);
      if (!p) return refresh();
      cur = { e, day, plan: p };
      dialog().showModal();
      if (p.car) paint();
      else load();
      return;
    }
    if (!cur || !ev.target.closest?.('#modal-leave')) return;
    const pick = ev.target.closest('[data-lv-i]');
    if (pick) {
      const c = cur.list?.[Number(pick.dataset.lvI)],
        key = keyOf(cur.e, cur.day);
      if (!c) return;
      const off = chosen()[key]?.t === c.leave;
      choose(
        key,
        off
          ? null
          : {
              t: c.leave,
              tz: c.depTz,
              line: c.lines
                .map((l) => l.name)
                .filter(Boolean)
                .join(' → '),
            },
      );
      haptic();
      paint();
      refresh();
      return;
    }
    const act = ev.target.closest('[data-lv]')?.dataset.lv;
    if (act) load(act === 'again' ? '' : cur[act] || '');
  });

  window.leave = { homeHtml, rowHtml, events, travel, stay, here };
  if (places.length) refresh(); // Skript lädt nach app.js
})();
