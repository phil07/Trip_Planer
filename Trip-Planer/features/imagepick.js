// ─── FALSCHES BILD? ANDERES AUSSUCHEN ───────────────────────────────────────
// Zeigt zu einer Aktivität weitere gefundene Fotos (freie Quellen aus features/actsources.js) zur Auswahl.
// Die Wahl steht in a.imgPick: 1 = selbst gewählt, 'none' = bewusst ohne Bild. Beides lässt die automatische
// Bildersuche danach in Ruhe; „Wieder automatisch“ hebt die Wahl auf.
(function () {
  'use strict';
  let cur = null, // { a, list, status, before }
    run = 0;
  function dialog() {
    let d = document.getElementById('modal-imgpick');
    if (d) return d;
    d = document.createElement('dialog');
    d.id = 'modal-imgpick';
    d.setAttribute('aria-labelledby', 'imgpick-title');
    d.innerHTML = `<h3 id="imgpick-title" tabindex="-1" autofocus></h3>
      <div class="dialog-body"><p class="settings-hint" id="imgpick-what"></p><div id="imgpick-body"></div></div>
      <div class="dialog-actions" id="imgpick-actions"></div>`;
    d.addEventListener('close', () => {
      cur = null;
      run++;
    });
    d.addEventListener('click', (ev) => {
      const b = ev.target.closest?.('[data-img-i], [data-img-act]');
      if (!b || !cur) return;
      if (b.dataset.imgI) return choose(cur.list[Number(b.dataset.imgI)]?.url || '', 1);
      if (b.dataset.imgAct === 'none') return choose('', 'none');
      if (b.dataset.imgAct === 'auto') return choose('', undefined);
      if (b.dataset.imgAct === 'again') load();
    });
    // Vorschau lädt nicht: aus der Auswahl nehmen (CSP erlaubt keine Inline-Handler; error blubbert nicht hoch)
    d.addEventListener('error', (ev) => ev.target.closest?.('.imgpick-item')?.remove(), true);
    document.getElementById('app').appendChild(d);
    return d;
  }
  function paint() {
    const d = dialog(),
      { a, list, status } = cur;
    d.querySelector('#imgpick-title').textContent = _t('imagepick.titel');
    d.querySelector('#imgpick-what').textContent = `${actTitle(a)} · ${a.topPlace}`;
    const msg =
      status === 'load' ? 'sucht' : status === 'fail' ? 'fehler' : list.length ? 'tippe' : 'keine';
    d.querySelector('#imgpick-body').innerHTML =
      `<p class="settings-hint" role="status">${escHtml(_t('imagepick.' + msg))}</p>
      <div class="imgpick-grid">${list
        .map(
          (x, i) =>
            `<button type="button" class="imgpick-item" data-img-i="${i}" aria-label="${escHtml(_t('imagepick.waehlen', { t: x.title || x.src }))}"><img src="${escHtml(wmThumb(x.url, 160))}" alt="" loading="lazy" decoding="async"><small>${escHtml(x.src)}</small></button>`,
        )
        .join('')}</div>`;
    const btn = (act, label) =>
      `<button type="button" class="btn btn-secondary" data-img-act="${act}">${escHtml(label)}</button>`;
    d.querySelector('#imgpick-actions').innerHTML =
      (status === 'fail' ? btn('again', _t('imagepick.nochmal')) : '') +
      (a.imgPick !== 'none' ? btn('none', _t('imagepick.ohne')) : '') +
      (a.imgPick ? btn('auto', _t('imagepick.automatisch')) : '') +
      `<button type="button" class="btn btn-secondary" data-click="closeDialog(this)">${escHtml(_t('imagepick.abbrechen'))}</button>`;
  }
  async function load() {
    const me = ++run,
      c = cur;
    c.status = 'load';
    c.list = [];
    paint();
    const add = (items) => {
      if (me !== run) return;
      const known = new Set([fileKey(c.a.imgUrl), ...c.list.map((x) => fileKey(x.url))]);
      const fresh = items.filter((x) => {
        const k = fileKey(x.url);
        return /^https:\/\//.test(x.url) && !known.has(k) && known.add(k);
      });
      if (!fresh.length) return;
      c.list = [...c.list, ...fresh].slice(0, 18);
      paint();
    };
    let failed = navigator.onLine === false;
    if (!failed)
      try {
        failed = !(await window.actSources.imageChoices(c.a, add));
      } catch (e) {
        softErr(e, 'Bilder zur Auswahl');
        failed = true;
      }
    if (me !== run) return;
    c.status = failed && !c.list.length ? 'fail' : 'ok';
    paint();
  }
  // Dieselbe Datei in anderer Größe oder von einem anderen Wikimedia-Server ist dasselbe Bild
  function fileKey(url) {
    const s = String(url || '').split('?')[0];
    const m =
      /\/thumb\/\w\/\w\w\/([^/]+)\//.exec(s) ||
      /Special:FilePath\/(.+)$/.exec(s) ||
      /wikimedia\.org\/wikipedia\/\w+\/\w\/\w\w\/([^/]+)$/.exec(s);
    if (!m) return String(url || '');
    try {
      return decodeURIComponent(m[1]).replace(/ /g, '_');
    } catch (e) {
      return m[1];
    }
  }
  function choose(url, pick) {
    const { a } = cur;
    const before = { imgUrl: a.imgUrl, imgPick: a.imgPick };
    set(a, url || null, pick);
    dialog().close();
    haptic();
    showUndoToast(_t(url ? 'imagepick.gemerkt' : pick ? 'imagepick.entfernt' : 'imagepick.wiederAuto'), () => set(a, before.imgUrl, before.imgPick)); // prettier-ignore
  }
  function set(a, url, pick) {
    a.imgUrl = url;
    a.imgPick = pick;
    if (!url) delete a.imgTried;
    persist();
    renderActs();
    renderDayPlan();
    window.poiSheet?.refresh?.();
  }
  function open(id) {
    const a = acts.find((x) => x.id === id);
    if (!a) return;
    cur = { a, list: [], status: 'load' };
    dialog().showModal();
    load();
  }
  window.imagePick = { open };
})();
