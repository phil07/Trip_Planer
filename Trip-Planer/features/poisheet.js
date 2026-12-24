// ─── EIN ORT, EIN SHEET ──────────────────────────────────────────────────
// Egal wo man einen Ort antippt (Aktivitäten, Suche „Überall gefunden“, Tagesplan, Karte):
// es öffnet dasselbe Sheet mit denselben Knöpfen an derselben Stelle – Einplanen, Route, „⋯“.
// Name wie in Google Maps, darunter der Name vor Ort; Entfernung immer von dir aus;
// ein Vorschlag nennt den Tag, an dem man ohnehin dort ist (ein Tipp plant ihn ein).
// Auf der Karte erscheint der Inhalt im Karten-Sheet (die Karte bleibt dahinter sichtbar),
// sonst schiebt sich ein eigenes Sheet über die Liste.
(function () {
  'use strict';
  let cur = null; // { kind: 'act', id } | { kind: 'web', r }
  let dlg = null,
    imgSeq = 0;
  // Sprachwechsel: geschlossenen Dialog verwerfen, beim nächsten Öffnen neu in der aktiven Sprache.
  document.addEventListener('tp:langchange', () => {
    if (dlg && !dlg.open) {
      dlg.remove();
      dlg = null;
    }
  });

  const kmTxt = (km) =>
    km < 1
      ? `${Math.round(km * 1000)} m`
      : `${km < 10 ? km.toFixed(1).replace('.', ',') : Math.round(km)} km`;
  const typeLabel = (t) => String(t || '').replace(/^[^\p{L}]+/u, '');
  const curAct = () => (cur?.kind === 'act' ? acts.find((a) => a.id === cur.id) || null : null);
  const onMap = () => document.getElementById('view-map')?.classList.contains('active');

  // Ortsdaten aus einer Aktivität oder einem Suchtreffer in eine Form bringen
  function data() {
    const a = curAct();
    if (a)
      return {
        a,
        title: actTitle(a),
        orig:
          a.orig && a.orig !== actTitle(a)
            ? a.orig
            : a.titleDe && a.titleDe !== a.title
              ? a.title
              : '',
        type: a.type,
        lat: a.lat,
        lng: a.lng,
        city: a.topPlace,
        img: a.imgUrl,
        desc: a.desc,
        notes: a.notes,
        rating: a.rating,
        srcs: Array.isArray(a.srcs) ? a.srcs : [],
      };
    if (cur?.kind !== 'web') return null;
    const r = cur.r,
      ns = nearestStation(r.lat, r.lng);
    return {
      a: null,
      title: r.title,
      orig: r.orig || '',
      type: r.type,
      lat: r.lat,
      lng: r.lng,
      city: ns ? clean(ns.st.name) : '',
      img: r.imgUrl || '',
      desc: '',
      notes: '',
      addr: r.addr || '',
      rating: r.rating || null,
      srcs: [...(r.srcs || [])],
    };
  }

  // Vorschlag: heute, wenn man an dem Ort ist, sonst der kommende Tag dort mit den wenigsten Punkten
  function suggest(city) {
    if (!city || !computedData[0]?.isoStart) return null;
    const T = todayISO(),
      days = placeDays(city).filter((d) => d >= T);
    if (!days.length) return null;
    const load = (d) => dayEntries(d).length;
    const day = days.includes(T) ? T : days.reduce((b, d) => (load(d) < load(b) ? d : b), days[0]);
    const no = Math.round((parseISODate(day) - parseISODate(computedData[0].isoStart)) / 864e5) + 1;
    return { day, no, n: load(day) };
  }

  function html() {
    const d = data();
    if (!d) return '';
    const { a } = d;
    const km =
      d.lat != null && userLocation
        ? distanceKm(userLocation.lat, userLocation.lng, d.lat, d.lng)
        : null;
    const stars = d.rating?.stars
      ? `<span class="poi-stars">${ico('star')} ${Number(d.rating.stars).toFixed(1).replace('.', ',')}</span>${d.rating.count ? ` (${Number(d.rating.count).toLocaleString('de-DE')})` : ''}`
      : '';
    const meta1 = [
      stars,
      escHtml(a && a.type === TRIP_TYPE ? _t('poisheet.misc.tagesausflug') : typeLabel(d.type)),
    ]
      .filter(Boolean)
      .join(' · ');
    const meta2 = [
      km != null ? `<b>${_t('poisheet.einOrtEin.kmVonDir', { km: kmTxt(km) })}</b>` : '',
      d.city ? _t('poisheet.misc.beiCity', { city: escHtml(d.city) }) : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const planned = a?.day
      ? `${parseISODate(a.day).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'numeric' })}`
      : '';
    const sug = !a?.day ? suggest(d.city) : null;
    const lang = typeof langForCountry === 'function' ? langForCountry(tripCountry).lang || '' : '';
    const own = a && (a.manual || a.found);
    return `${d.img ? photoHtml(d.img, a) : a && !imgSearchDue(a) ? subHtml(a) : '<div class="poi-photo" hidden></div>'}
            <div class="poi-body">
                <h3 class="poi-title" id="poi-title">${escHtml(d.title)}</h3>
                ${d.orig ? `<div class="poi-orig"${lang ? ` lang="${esc(lang)}"` : ''}>${escHtml(d.orig)}</div>` : ''}
                ${meta1 ? `<div class="poi-meta">${meta1}</div>` : ''}
                ${meta2 ? `<div class="poi-meta">${meta2}</div>` : ''}
                ${window.ratings?.html(a || d, 'sheet') || ''}
                <div class="poi-actions">
                    <button type="button" class="btn poi-plan${planned ? ' is-planned' : ''}" data-click="poiSheet.plan()">${ico(planned ? 'check-circle' : 'plus')}<span>${planned ? escHtml(planned) : _t('poisheet.einOrtEin.einplanen')}</span></button>
                    <button type="button" class="btn btn-secondary poi-route" data-click="poiSheet.route()"${d.lat == null ? ' disabled' : ''}>${ico('navigation-arrow')}<span>${_t('poisheet.einOrtEin.route')}</span></button>
                    <details class="act-more place-more poi-more">
                        <summary class="btn btn-secondary poi-more-btn" aria-label="${_t('poisheet.einOrtEin.weitereAktionenFuer')} ${escHtml(d.title)}">${ico('dots-three', '⋯')}</summary>
                        <div class="att-menu-list">
                            ${d.lat != null && !onMap() ? `<button type="button" data-click="poiSheet.showMap()">${ico('map-trifold')}<span>${_t('poisheet.einOrtEin.aufDerKarte')}</span></button>` : ''}
                            ${a ? `<button type="button" data-click="poiSheet.taxi()">${ico('taxi', '🚕')}<span>${_t('poisheet.einOrtEin.taxiKarte')}</span></button>` : ''}
                            <button type="button" data-click="poiSheet.web()">${ico('globe-simple')}<span>${_t('poisheet.einOrtEin.imWebSuchen')}</span></button>
                            ${a ? `<button type="button" data-id="${escHtml(String(a.id))}" data-click="openImagePick(+this.dataset.id)">${ico('image', '🖼️')}<span>${_t(a.imgUrl ? 'imagepick.falsch' : 'imagepick.suchen')}</span></button>` : ''}
                            ${own ? `<button type="button" class="danger" data-click="poiSheet.del()">${ico('trash', '🗑️')}<span>${_t('poisheet.einOrtEin.loeschen')}</span></button>` : ''}
                        </div>
                    </details>
                </div>
                ${sug ? `<button type="button" class="poi-hint" data-click="poiSheet.planSuggested()">${ico('calendar-plus')}<span>${_t('poisheet.einOrtEin.passtZu')} <b>${_t('poisheet.einOrtEin.tagNo', { no: sug.no })} ${escHtml(fmtDayShort(sug.day))}</b> – ${sug.day === todayISO() ? _t('poisheet.einOrtEin.heuteBistDu') : _t('poisheet.einOrtEin.anDemTagBistDu')} in ${escHtml(d.city)}${sug.n ? _t('poisheet.einOrtEin.nPGeplant', { n: sug.n, p: sug.n === 1 ? _t('poisheet.einOrtEin.punkt') : _t('poisheet.einOrtEin.punkte') }) : _t('poisheet.einOrtEin.nochNichtsGeplant')}.</span></button>` : ''}
                ${a ? window.openingHours?.warnHtml(a) || '' : ''}
                ${d.desc ? `<p class="poi-desc">${escHtml(descText(d.desc))}</p>` : ''}
                ${d.notes ? `<p class="poi-notes">${escHtml(d.notes)}</p>` : ''}
                ${d.addr ? `<p class="poi-addr">${escHtml(d.addr)}</p>` : ''}
                ${d.srcs.length ? `<p class="poi-src">${_t('poisheet.einOrtEin.quellen')} ${escHtml(d.srcs.slice(0, 4).join(', '))}</p>` : ''}
            </div>`;
  }

  // Foto; stammt es von der offiziellen Website des Ziels, steht die Quelle mit Link dabei
  function photoHtml(url, a) {
    const src = escHtml(wmThumb(url, 400)),
      site = a ? imgSite(a) : '';
    return site
      ? `<figure class="poi-photo poi-sub"><img src="${src}" alt="" decoding="async" data-error="poiSheet.subFail(this)"><figcaption><a href="https://${escHtml(site)}/" target="_blank" rel="noopener">${escHtml(_t('subimage.website', { site }))}</a></figcaption></figure>`
      : `<img class="poi-photo" src="${src}" alt="" decoding="async" data-error="removeEl(this)">`;
  }
  // Ersatzbild mit Beschriftung und Quelle (core/subimage.js)
  function subHtml(a) {
    const s = window.substituteImage?.(a);
    if (!s) return '<div class="poi-photo" hidden></div>';
    return `<figure class="poi-photo poi-sub"><img src="${escHtml(s.url)}" alt="" decoding="async" data-error="poiSheet.subFail(this)"><figcaption>${escHtml(s.note)} · <a href="${escHtml(s.href)}" target="_blank" rel="noopener">${escHtml(s.source)}</a></figcaption></figure>`;
  }
  // Foto nachladen, wenn die Aktivität noch keins hat (gleiche Quellen wie in der Liste)
  function loadImage(root) {
    const a = curAct(),
      seq = ++imgSeq;
    if (!a || !imgSearchDue(a)) return;
    searchActImage(a)
      .then((url) => {
        if (seq !== imgSeq) return;
        const ph = root.querySelector('.poi-photo');
        if (ph && ph.tagName !== 'IMG') ph.outerHTML = url ? photoHtml(url, a) : subHtml(a);
      })
      .catch((e) => window.softErr?.(e));
  }

  function ensureDialog() {
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = 'modal-poi';
    dlg.className = 'poi-sheet';
    dlg.setAttribute('aria-labelledby', 'poi-title');
    dlg.innerHTML = `<div class="sheet-handle poi-grab" aria-hidden="true"></div><button type="button" class="poi-close" data-click="closeDialog(this)" aria-label="${_t('poisheet.einOrtEin.schliessen')}"><i class="ph ph-x" aria-hidden="true"></i></button><div class="poi-content" tabindex="-1"></div>`;
    document.getElementById('app').appendChild(dlg);
    // Tipp neben das Sheet schließt, nach unten wischen auch
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
    dlg.addEventListener('close', () => {
      if (cur && !onMap()) cur = null;
    });
    if (typeof swipeSheet === 'function')
      swipeSheet(
        dlg,
        (el) => el.closest('.poi-grab, .poi-photo, .poi-title'),
        (dir) => {
          if (dir === 'down') dlg.close();
        },
      );
    return dlg;
  }

  // Rendert ins passende Sheet: Karten-Sheet, wenn die Karte offen ist, sonst eigenes Sheet
  function show() {
    window.ratings?.reset();
    draw();
    window.ratings?.scan();
  }
  function draw() {
    if (onMap()) {
      const box = document.getElementById('bs-act');
      document.getElementById('bs-place').style.display = 'none';
      box.hidden = false;
      box.className = 'poi-inline';
      box.innerHTML = html();
      loadImage(box);
      localizeDesc(box);
      bottomSheet.classList.add('open');
      return;
    }
    const d = ensureDialog();
    d.querySelector('.poi-content').innerHTML = html();
    d.querySelector('.poi-content').scrollTop = 0;
    loadImage(d);
    localizeDesc(d);
    // Fokus auf den Inhalt statt auf „Schließen“ (sonst steht dort ein Fokusring)
    if (!d.open) {
      d.showModal();
      d.querySelector('.poi-content').focus({ preventScroll: true });
    }
  }
  // Englisch: Beschreibung nach dem Rendern durch die Übersetzung ersetzen
  function localizeDesc(root) {
    const el = root?.querySelector('.poi-desc');
    const a = cur?.kind === 'act' ? curAct() : null;
    if (el && a?.desc) fillDesc(el, a);
  }
  function refresh() {
    redraw();
    window.ratings?.scan();
  }
  function redraw() {
    if (!cur) return;
    if (cur.kind === 'act' && !curAct()) {
      close();
      return;
    }
    if (dlg?.open) {
      dlg.querySelector('.poi-content').innerHTML = html();
      localizeDesc(dlg);
      return;
    }
    const box = document.getElementById('bs-act');
    if (onMap() && box && !box.hidden && bottomSheet.classList.contains('open'))
      box.innerHTML = html();
  }
  function close() {
    if (dlg?.open) dlg.close();
    cur = null;
  }

  const openAct = (id) => {
    const a = acts.find((x) => x.id === Number(id));
    if (!a) return;
    haptic();
    cur = { kind: 'act', id: a.id };
    show();
  };
  function openWeb(i) {
    const r = webCache.get(webNorm(actSearch))?.items?.[Number(i)];
    if (!r) return;
    haptic();
    // Schon in der Liste? Dann die eigene Aktivität zeigen (mit Plan, Notizen, Foto)
    const have =
      typeof webAlreadyIn === 'function' && webAlreadyIn(r)
        ? acts.find(
            (a) =>
              a.lat != null &&
              distanceKm(a.lat, a.lng, r.lat, r.lng) < 0.15 &&
              (a.title === r.title || actTitle(a) === r.title),
          )
        : null;
    cur = have ? { kind: 'act', id: have.id } : { kind: 'web', r };
    show();
  }

  // Suchtreffer erst in die Liste übernehmen, damit Planen, Taxi-Karte & Co. eine Aktivität haben
  function ensureAct() {
    const a = curAct();
    if (a || cur?.kind !== 'web') return a;
    const i = webCache.get(webNorm(actSearch))?.items?.indexOf(cur.r);
    const added = i >= 0 ? addWebResult(i) : null;
    if (added) cur = { kind: 'act', id: added.id };
    return added;
  }
  function plan() {
    const a = ensureAct();
    if (a) openActDayPicker(a.id);
  }
  function planSuggested() {
    const a = ensureAct();
    if (!a) return;
    const s = suggest(a.topPlace);
    if (!s) return openActDayPicker(a.id);
    a.favorite = true;
    setActDay(a.id, s.day);
    renderActs();
    drawMap();
    showToast(
      _t('poisheet.einOrtEin.aAmDayEingeplant', { a: actTitle(a), day: fmtDayShort(s.day) }),
    );
    refresh();
  }
  function route() {
    const a = curAct(),
      d = data();
    if (!d || d.lat == null) return;
    openNav(a ? actNavUrl(a) : navUrl(d.lat, d.lng, `${d.title}, ${d.city}`));
  }
  function showMap() {
    const d = data();
    if (!d || d.lat == null) return;
    const keep = cur;
    if (dlg?.open) dlg.close();
    cur = keep;
    showOnMap(d.lat, d.lng, d.title, d.desc, d.a ? d.a.id : null);
  }
  function taxi() {
    const a = curAct();
    if (a) {
      if (dlg?.open) dlg.close();
      window.taxiCard?.openAct(a.id);
    }
  }
  function web() {
    const d = data();
    if (d) window.open(googleSearchDe(`${d.title} ${d.city} ${tripCountry}`), '_blank');
  }
  function del() {
    const a = curAct();
    if (!a) return;
    close();
    bottomSheet?.classList.remove('open');
    deleteOwnAct(a.id);
  }

  // Karten-Sheet für Orte ohne eigene Aktivität (z. B. „Auf der Karte“ eines Suchtreffers)
  function showOnMapSheet(actId, fallback) {
    if (actId != null && acts.some((a) => a.id === actId)) cur = { kind: 'act', id: actId };
    else if (!cur || cur.kind !== 'web') cur = fallback ? { kind: 'web', r: fallback } : null;
    if (cur) show();
  }

  // „⋯“ klappt nach unten auf
  document.addEventListener(
    'toggle',
    (e) => {
      const d = e.target;
      if (!d?.matches?.('.poi-more')) return;
      // Platz unter den Knöpfen schaffen: das Sheet wächst nach oben, Titel und Knöpfe bleiben sichtbar
      const body = d.closest('.poi-body'),
        menu = d.querySelector('.att-menu-list');
      if (body)
        body.style.paddingBottom =
          d.open && menu
            ? `${Math.max(22, menu.offsetHeight + 28 - (body.getBoundingClientRect().bottom - d.getBoundingClientRect().bottom))}px`
            : '';
      if (d.open) requestAnimationFrame(() => menu?.scrollIntoView({ block: 'nearest' }));
    },
    true,
  );

  window.poiSheet = {
    subFail: (img) => (img.closest('.poi-photo').hidden = true),
    openAct,
    openWeb,
    refresh,
    close,
    plan,
    planSuggested,
    route,
    showMap,
    taxi,
    web,
    del,
    showOnMapSheet,
    isOpen: () => !!cur,
  };
})();
