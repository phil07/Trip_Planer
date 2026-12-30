// ─── OFFLINE-CHECK UND DATENSICHERUNG ─────────────────────────────────────
// Vor der Reise prüft die App selbst, was ohne Netz funktioniert: App-Dateien, Kartenkacheln um jede
// Station und Unterkunft, Taxi-Karten, Wechselkurs, Wetter, Dokumente – und ob die Reise gesichert ist.
// Was fehlt, lädt „Fehlendes laden“ im WLAN nach. Dazu bittet die App den Browser, ihre Daten dauerhaft
// zu speichern (sonst darf er sie bei Platzmangel löschen).
(function () {
  'use strict';
  const RESULT_KEY = 'tp_offline_check'; // { t, ok, missing }
  const HOME_LATER_KEY = 'tp_offline_later'; // Datum (ISO), an dem „Später“ getippt wurde
  const FULL_KEY = 'tp_last_full_backup'; // letztes vollständiges, verschlüsseltes Backup (app.js)
  const TILE_URL = (s, z, x, y) => `https://${s}.tile.openstreetmap.de/${z}/${x}/${y}.png`;
  // Umkreis je Zoomstufe (km): weit genug für Orientierung, eng genug für wenige hundert Kacheln
  const ZOOM_KM = { 11: 6, 12: 4, 13: 2.5, 14: 1.5, 15: 0.8 };
  const DAY = 864e5;
  const native = () => !!window.Capacitor?.isNativePlatform?.();
  const readJ = (k) => {
    try {
      return JSON.parse(localStorage.getItem(k) || 'null');
    } catch (e) {
      return null;
    }
  };
  const writeJ = (k, v) => {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch (e) {
      window.softErr?.(e);
    }
  };
  const ago = (t) => {
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 2) return _t('offline.misc.geradeEben');
    if (m < 60) return _t('offline.misc.vorMin', { m });
    const h = Math.round(m / 60);
    if (h < 36) return _t('offline.misc.vorStd', { h });
    return _t('offline.offlineCheckUnd.vorRoundTagen', { round: Math.round(h / 24) });
  };

  // ── Kartenkacheln: welche braucht man für die Stationen? ──
  // Englisch/Japanisch: Vektorkarte mit eigenen Kacheln (features/basemap.js)
  const vector = () => (window.baseMap?.usable() ? window.baseMap.offline : null);
  function tilesFor(lat, lng) {
    const out = [];
    for (const [zs, km] of Object.entries(vector()?.ZOOM_KM || ZOOM_KM)) {
      const z = +zs,
        n = 2 ** z,
        dLat = km / 111,
        dLng = km / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
      const tx = (lo) => Math.floor(((lo + 180) / 360) * n);
      const ty = (la) => {
        const r = (la * Math.PI) / 180;
        return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
      };
      for (let x = tx(lng - dLng); x <= tx(lng + dLng); x++)
        for (let y = ty(lat + dLat); y <= ty(lat - dLat); y++) out.push([z, x, y]);
    }
    return out;
  }
  function neededTiles() {
    const seen = new Map(),
      keyOf = vector()?.key || ((z, x, y) => tileKey(TILE_URL('a', z, x, y)));
    (typeof places !== 'undefined' ? places : []).forEach((p) => {
      const pts = [
        [p.lat, p.lng],
        [p.hotelLat, p.hotelLng],
      ].filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
      pts.forEach(([a, b]) =>
        tilesFor(a, b).forEach(([z, x, y]) => {
          const key = keyOf(z, x, y);
          if (!seen.has(key)) seen.set(key, [z, x, y]);
        }),
      );
    });
    return seen;
  }
  async function missingTiles() {
    const need = neededTiles();
    if (vector() && need.size) return vector().missing(need);
    if (!window.caches) return { need: need.size, missing: [] };
    const c = await caches.open(TILE_CACHE),
      missing = [];
    for (const [key, t] of need) if (!(await c.match(key))) missing.push([key, t]);
    return { need: need.size, missing };
  }
  async function downloadTiles(missing, onProgress) {
    if (vector()) return vector().download(missing, onProgress);
    const c = await caches.open(TILE_CACHE);
    let done = 0,
      failed = 0,
      i = 0;
    // Zwei gleichzeitige Abrufe – freundlich zum Kachelserver
    const worker = async () => {
      while (i < missing.length) {
        const [key, [z, x, y]] = missing[i++];
        if (navigator.onLine === false) {
          failed++;
          continue;
        }
        try {
          const res = await fetch(TILE_URL('abc'[(x + y) % 3], z, x, y), { mode: 'cors' });
          if (!res.ok) throw new Error('tile ' + res.status);
          await c.put(key, res);
        } catch (e) {
          failed++;
        }
        onProgress?.(++done, missing.length);
      }
    };
    await Promise.all([worker(), worker()]);
    return failed;
  }

  // ── Sicherung ──
  async function persisted() {
    if (native()) return true; // In der App löscht Android die Daten nicht von sich aus
    try {
      return !!(await navigator.storage?.persisted?.());
    } catch (e) {
      return false;
    }
  }
  async function askPersist() {
    try {
      return !!(await navigator.storage?.persist?.());
    } catch (e) {
      window.softErr?.(e);
      return false;
    }
  }
  function backupInfo() {
    const meta = readJ('tp_sync_meta') || {};
    const cloud = meta.enabled && meta.lastSync ? Date.parse(meta.lastSync) : 0;
    // Nur ein vollständiges Backup (mit Dokumenten) zählt – der reine JSON-Export nicht.
    const file = Number((readJ(FULL_KEY) || {}).at) || 0;
    const ok = (cloud && Date.now() - cloud < 2 * DAY) || (file && Date.now() - file < 14 * DAY);
    const parts = [
      cloud
        ? _t('rest2.modB.driveStand', { t: ago(cloud) })
        : meta.enabled
          ? _t('offline.misc.driveVerbunden')
          : _t('offline.misc.driveAus'),
      file
        ? _t('offline.offlineCheckUnd.vollstaendigesBackupFile', { file: ago(file) })
        : _t('offline.offlineCheckUnd.nochKeinVollstaendigesBackup'),
    ];
    return { ok: !!ok, text: parts.join(' · ') };
  }

  // ── Die Prüfung ──
  async function run() {
    const rows = [];
    // 1. App-Dateien
    let appOk = native();
    if (!appOk && window.caches) {
      try {
        appOk =
          !!navigator.serviceWorker?.controller &&
          (await caches.keys()).includes('trip-planer-' + APP_VERSION);
      } catch (e) {
        window.softErr?.(e);
      }
    }
    rows.push({
      id: 'app',
      icon: 'device-mobile',
      title: _t('rest2.modB.app'),
      ok: appOk,
      text: appOk
        ? _t('offline.misc.startetOhneNetz')
        : _t('offline.offlineCheckUnd.nochNichtOfflineGespeichertApp'),
      action: appOk ? null : [_t('offline.misc.neuLaden'), 'reload'],
    });
    // 2. Karten
    const t = await missingTiles();
    const have = t.need - t.missing.length;
    rows.push({
      id: 'map',
      icon: 'map-trifold',
      title: _t('offline.offlineCheckUnd.karten'),
      ok: !t.need || t.missing.length <= t.need * 0.05,
      text: !t.need
        ? _t('offline.offlineCheckUnd.nochKeineStationenMitOrt')
        : t.missing.length
          ? _t('offline.offlineCheckUnd.haveVonNeedKartenstueckenUm', {
              have,
              need: t.need,
              max: Math.max(1, Math.round(t.missing.length * (vector()?.MB_PER_TILE || 25 / 1024))),
            })
          : _t('offline.offlineCheckUnd.rundUmAlleStationenUnd'),
      fix: t.missing.length ? 'tiles' : null,
      _missing: t.missing,
    });
    // 3. Taxi-Karten
    const hotels = (typeof places !== 'undefined' ? places : []).filter((p) => p.hotel);
    const ready = hotels.filter((p) => window.taxiCard?.ready(p)).length;
    rows.push({
      id: 'taxi',
      icon: 'taxi',
      title: _t('offline.offlineCheckUnd.taxiKarten'),
      ok: ready === hotels.length,
      text: !hotels.length
        ? _t('offline.offlineCheckUnd.nochKeineUnterkuenfteEingetragen')
        : _t('offline.offlineCheckUnd.readyVonNUnterkuenftenIn', { ready, n: hotels.length }),
      fix: ready < hotels.length ? 'taxi' : null,
    });
    // 4. Wechselkurs
    const fx = typeof loadFxCache === 'function' ? loadFxCache() : null;
    const fxOk = !!fx && Date.now() - fx.ts < 3 * DAY;
    rows.push({
      id: 'fx',
      icon: 'currency-circle-dollar',
      title: _t('offline.misc.wechselkurs'),
      ok: fxOk,
      text: fx
        ? _t('offline.offlineCheckUnd.standTs', { ts: ago(fx.ts) })
        : _t('offline.offlineCheckUnd.nochNichtGeladen'),
      fix: fxOk ? null : 'fx',
    });
    // 5. Wetter
    const wx = readJ('tp_weather_cache'),
      wt = wx && wx.fc ? Math.max(0, ...Object.values(wx.fc).map((f) => +f.t || 0)) : 0;
    rows.push({
      id: 'wx',
      icon: 'cloud-sun',
      title: _t('offline.offlineCheckUnd.wetter'),
      ok: !!wt && Date.now() - wt < DAY,
      text: wt
        ? _t('offline.offlineCheckUnd.vorhersageWt', { wt: ago(wt) })
        : _t('offline.offlineCheckUnd.nochKeineVorhersageGespeichert'),
      fix: wt && Date.now() - wt < DAY ? null : 'wx',
    });
    // 6. Dokumente (liegen immer auf dem Gerät)
    let docs = 0;
    try {
      docs = (await window.documentsFeature?.sync?.list?.())?.length || 0;
    } catch (e) {
      window.softErr?.(e);
    }
    rows.push({
      id: 'docs',
      icon: 'file-text',
      title: _t('offline.misc.dokumenteTitel'),
      ok: docs > 0,
      soft: true,
      text: docs
        ? _t('offline.offlineCheckUnd.docsPAufDiesemGeraet', {
            docs,
            p:
              docs === 1
                ? _t('offline.offlineCheckUnd.dokument')
                : _t('offline.offlineCheckUnd.dokumente'),
          })
        : _t('offline.offlineCheckUnd.nochKeinePassTicketsUnd'),
      action: docs ? null : [_t('offline.offlineCheckUnd.oeffnen'), 'docs'],
    });
    // 7. Sicherung
    const per = await persisted(),
      b = backupInfo();
    rows.push({
      id: 'backup',
      icon: 'shield-check',
      title: _t('offline.misc.sicherung'),
      ok: per && b.ok,
      text: `${per ? _t('offline.offlineCheckUnd.dauerhaftGespeichert') : _t('offline.offlineCheckUnd.browserDarfDieDatenBei')} · ${b.text}`,
      fix: per ? null : 'persist',
      action: b.ok ? null : [_t('offline.misc.sichern'), 'export'],
    });
    const missing = rows.filter((r) => !r.ok && !r.soft).length;
    writeJ(RESULT_KEY, { t: Date.now(), ok: !missing, missing });
    return rows;
  }

  // ── Dialog ──
  let dlg = null,
    rows = [],
    busy = false;
  // Sprachwechsel: geschlossenen Dialog verwerfen, beim nächsten Öffnen neu in der aktiven Sprache.
  document.addEventListener('tp:langchange', () => {
    if (dlg && !dlg.open) {
      dlg.remove();
      dlg = null;
    }
    // Karte auf der Startseite in der neuen Sprache neu anlegen
    if (document.getElementById('homeOffline')) {
      document.getElementById('homeOffline').remove();
      renderHome();
    }
  });
  function ensureDialog() {
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = 'modal-offline';
    dlg.setAttribute('aria-labelledby', 'offline-title');
    dlg.innerHTML = `<h3 id="offline-title" tabindex="-1">${_t('offline.offlineCheckUnd.bereitFuerUnterwegs')}</h3>
            <div class="dialog-body">
                <p class="settings-hint" id="offline-sum">${_t('offline.offlineCheckUnd.wirdGeprueft')}</p>
                <ul class="offline-list" id="offline-list" aria-live="polite"></ul>
            </div>
            <div class="dialog-actions">
                <button type="button" class="btn" id="offline-fix" data-click="offlineCheck.fix()" hidden>${_t('offline.offlineCheckUnd.fehlendesLaden')}</button>
                <button type="button" class="btn btn-secondary" data-click="closeDialog(this)">${_t('offline.offlineCheckUnd.schliessen')}</button>
            </div>`;
    document.getElementById('app').appendChild(dlg);
    dlg.querySelector('#offline-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const a = b.dataset.act;
      if (a === 'reload') location.reload();
      else if (a === 'export') {
        dlg.close();
        (window.fullBackupAvailable?.() ? exportFullBackup() : exportTripData()).then(() =>
          renderSettingsLine(),
        );
      } else if (a === 'docs') {
        dlg.close();
        switchView('view-documents', _t('offline.misc.dokumenteTitel'));
      }
    });
    return dlg;
  }
  function render(progress) {
    const list = dlg.querySelector('#offline-list');
    list.innerHTML = rows
      .map((r) => {
        const state = progress?.[r.id]
          ? 'is-busy'
          : r.ok
            ? 'is-ok'
            : r.soft
              ? 'is-soft'
              : 'is-miss';
        const ic = progress?.[r.id]
          ? 'circle-notch'
          : r.ok
            ? 'check-circle'
            : r.soft
              ? 'info'
              : 'warning-circle';
        return `<li class="offline-row ${state}" data-row="${r.id}">
                <span class="offline-state" aria-hidden="true">${ico(ic)}</span>
                <span class="offline-t"><b>${ico(r.icon)} ${r.title}</b><small>${escHtml(progress?.[r.id] || r.text)}</small></span>
                ${r.action && !progress ? `<button type="button" class="btn btn-secondary offline-act" data-act="${r.action[1]}">${r.action[0]}</button>` : ''}
            </li>`;
      })
      .join('');
    const missing = rows.filter((r) => !r.ok && !r.soft).length;
    dlg.querySelector('#offline-sum').textContent = progress
      ? _t('offline.offlineCheckUnd.wirdGeladenAmBestenIm')
      : missing
        ? _t('offline.offlineCheckUnd.missingPNoch', {
            missing,
            p:
              missing === 1
                ? _t('offline.offlineCheckUnd.punktFehlt')
                : _t('offline.offlineCheckUnd.punkteFehlen'),
          })
        : _t('offline.offlineCheckUnd.allesBereitDieReiseFunktioniert');
    const fix = dlg.querySelector('#offline-fix');
    fix.hidden = !!progress || !rows.some((r) => r.fix);
    fix.disabled = navigator.onLine === false;
    fix.textContent =
      navigator.onLine === false
        ? _t('offline.offlineCheckUnd.fehlendesLadenKeinNetz')
        : _t('offline.offlineCheckUnd.fehlendesLaden');
  }
  async function open() {
    ensureDialog();
    // Fokus auf die Überschrift, nicht auf „Schließen“ (sonst steht dort ein Fokusring)
    if (!dlg.open) {
      dlg.showModal();
      dlg.querySelector('#offline-title').focus({ preventScroll: true });
    }
    dlg.querySelector('#offline-sum').textContent = _t('offline.offlineCheckUnd.wirdGeprueft');
    rows = await run();
    render();
    renderSettingsLine();
    renderHome();
  }
  async function fix() {
    if (busy || !dlg) return;
    busy = true;
    const progress = {};
    const step = (id, txt) => {
      progress[id] = txt;
      render(progress);
    };
    try {
      for (const r of rows.filter((x) => x.fix)) {
        if (r.fix === 'tiles') {
          step('map', _t('offline.offlineCheckUnd.x0VonNKartenstuecken', { n: r._missing.length }));
          const failed = await downloadTiles(r._missing, (d, n) =>
            step('map', _t('offline.offlineCheckUnd.dVonNKartenstuecken', { d, n })),
          );
          if (failed)
            window.softErr?.(
              new Error(
                _t('offline.offlineCheckUnd.offlineCheckFailedKartenstueckeNicht', { failed }),
              ),
            );
        } else if (r.fix === 'taxi') {
          step('taxi', _t('offline.offlineCheckUnd.adressenWerdenUebersetzt'));
          await window.taxiCard?.prefetch();
        } else if (r.fix === 'fx') {
          step('fx', _t('offline.offlineCheckUnd.kursWirdGeladen'));
          await refreshFxRate(true);
        } else if (r.fix === 'wx') {
          step('wx', _t('offline.offlineCheckUnd.vorhersageWirdGeladen'));
          await window.weatherFeature?.refresh?.();
          await new Promise((res) => setTimeout(res, 1500));
        } else if (r.fix === 'persist') {
          step('backup', _t('offline.offlineCheckUnd.dauerhaftenSpeicherAnfragen'));
          await askPersist();
        }
        delete progress[r.id];
      }
    } finally {
      busy = false;
    }
    rows = await run();
    if (dlg.open) render();
    renderSettingsLine();
    renderHome();
  }

  // ── Einstellungen: Status unter „Backup“ ──
  function renderSettingsLine() {
    const el = document.getElementById('offline-status');
    if (!el) return;
    const r = readJ(RESULT_KEY),
      b = backupInfo();
    el.textContent = r
      ? _t('offline.offlineCheckUnd.geprueftTP', {
          t: ago(r.t),
          p: r.ok
            ? _t('offline.offlineCheckUnd.allesBereit')
            : `${r.missing} ${r.missing === 1 ? _t('offline.offlineCheckUnd.punktFehlt') : _t('offline.offlineCheckUnd.punkteFehlen')}`,
        })
      : b.text;
  }

  // ── Start: kurz vor der Reise einmal anstoßen ──
  function renderHome() {
    const next = document.getElementById('homeNext');
    let box = document.getElementById('homeOffline');
    const start = typeof computedData !== 'undefined' && computedData[0]?.isoStart;
    const until = start ? Math.round((parseISODate(start) - parseISODate(todayISO())) / DAY) : null;
    const r = readJ(RESULT_KEY);
    const show =
      next &&
      until != null &&
      until >= 0 &&
      until <= 3 &&
      !(r && r.ok && Date.now() - r.t < 2 * DAY) &&
      localStorage.getItem(HOME_LATER_KEY) !== todayISO();
    if (!show) {
      box?.remove();
      return;
    }
    if (box) return;
    box = document.createElement('div');
    box.id = 'homeOffline';
    box.className = 'home-card notify-ask';
    box.innerHTML = `<div class="home-card-title">${ico('wifi-slash')} ${_t('offline.offlineCheckUnd.bereitFuerUnterwegs')}</div>
            <div class="home-card-meta">${until === 0 ? _t('offline.offlineCheckUnd.heute') : until === 1 ? _t('offline.offlineCheckUnd.morgen') : _t('offline.offlineCheckUnd.inUntilTagen', { until })} ${_t('offline.offlineCheckUnd.gehtSLosPruefeOb')}</div>
            <div class="notify-ask-btns"><button type="button" class="btn" data-click="offlineCheck.open()">${_t('offline.offlineCheckUnd.pruefen')}</button><button type="button" class="btn btn-secondary" data-click="offlineCheck.later()">${_t('offline.offlineCheckUnd.spaeter')}</button></div>`;
    next.after(box);
  }
  function later() {
    try {
      localStorage.setItem(HOME_LATER_KEY, todayISO());
    } catch (e) {
      window.softErr?.(e);
    }
    document.getElementById('homeOffline')?.remove();
  }

  // Installierte App: dauerhaften Speicher gleich anfragen (Chrome fragt dafür nicht nach)
  setTimeout(async () => {
    try {
      if (
        native() ||
        !navigator.storage?.persist ||
        !(typeof places !== 'undefined' && places.length)
      )
        return;
      if (await persisted()) return;
      if (matchMedia('(display-mode: standalone)').matches) await askPersist();
    } catch (e) {
      window.softErr?.(e);
    }
  }, 4000);

  window.offlineCheck = { open, fix, run, later, renderHome, renderSettingsLine, neededTiles };
  renderSettingsLine();
  renderHome();
})();
