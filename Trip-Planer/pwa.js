// Service Worker, Updates, Installieren (läuft sofort beim Parsen, vor den defer-Skripten).
// Ausgelagert aus index.html, damit die Seite ohne Inline-Skript auskommt (strenge Content-Security-Policy).
// Nach einem Reload prüfen, ob das angestoßene Update tatsächlich griff
(function checkUpdateResult() {
  var from = localStorage.getItem('pendingUpdateFrom');
  if (from === null) return;
  localStorage.removeItem('pendingUpdateFrom');
  var now = self.APP_VERSION;
  // Meldung erst nach den defer-Skripten: _t() (core/i18n.js) gibt es beim Parsen noch nicht
  var show = function () {
    if (now !== from) showResultToast(_t('pwa.general.updateErfolgreichJetztNow', { now }), 'ok');
    else showResultToast(_t('pwa.general.updateFehlgeschlagenWeiterhinNow', { now }), 'err');
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show);
  else show();
})();

// In der Android-App ohne Service Worker: die Oberfläche liegt in der APK, Updates kommen über neue APKs.
if ('serviceWorker' in navigator && !isNativeApp()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('sw.js')
      .then((reg) => {
        console.log('SW registered:', reg.scope);
        // Neue Version im Hintergrund gefunden -> Hinweis anzeigen, sobald bereit
        reg.addEventListener('updatefound', () => {
          const sw = reg.installing;
          if (!sw) return;
          webProgressStart();
          sw.addEventListener('statechange', () => {
            // Nur wenn schon eine alte Version lief (echtes Update, keine Erstinstallation)
            if (sw.state === 'installed' && navigator.serviceWorker.controller) {
              showUpdateToast(reg);
            }
          });
        });
        if (reg.waiting && navigator.serviceWorker.controller) showUpdateToast(reg);
        // Beim Start gleich still nach einer neuen Version suchen (wie „Prüfen“, aber ohne
        // „bereits aktuell“-Meldung): Gibt es eine, meldet sich 'updatefound' oben.
        else if (navigator.onLine !== false) reg.update().catch(() => {});
      })
      .catch((err) => console.warn('SW registration failed:', err));
    // Reload, sobald der neue SW die Kontrolle übernimmt
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
  });

  // Stille Update-Prüfung: beim Zurückkehren in die App und alle 10 Minuten.
  // Findet reg.update() eine neue Version, zeigt 'updatefound' den Update-Hinweis.
  let lastSilentCheck = 0;
  function silentUpdateCheck() {
    if (Date.now() - lastSilentCheck < 60 * 1000) return;
    lastSilentCheck = Date.now();
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        if (!reg) return;
        if (reg.waiting && navigator.serviceWorker.controller) {
          showUpdateToast(reg);
          return;
        }
        return reg.update();
      })
      .catch(() => {});
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') silentUpdateCheck();
  });
  window.addEventListener('online', silentUpdateCheck);
  setInterval(
    () => {
      if (document.visibilityState === 'visible') silentUpdateCheck();
    },
    10 * 60 * 1000,
  );

  async function registerBackgroundUpdateCheck() {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return;
    if (reg.periodicSync) {
      try {
        const st = await navigator.permissions.query({ name: 'periodic-background-sync' });
        if (st.state === 'granted')
          await reg.periodicSync.register('check-update', { minInterval: 6 * 60 * 60 * 1000 });
      } catch (e) {
        console.warn('periodicSync:', e);
      }
    }
    if (reg.sync) reg.sync.register('check-online').catch(() => {});
  }

  window.enableUpdateNotifications = async function () {
    if (!('Notification' in window)) {
      showResultToast(_t('pwa.general.benachrichtigungenWerdenHierNichtUnterstuetzt'), 'err');
      return;
    }
    let perm = Notification.permission;
    if (perm === 'default') perm = await Notification.requestPermission();
    if (perm === 'granted') {
      await registerBackgroundUpdateCheck();
      showResultToast(_t('pwa.general.duWirstUeberNeueVersionen'), 'ok');
    } else {
      showResultToast(_t('pwa.general.benachrichtigungenBlockiertInDenBrowser'), 'err');
    }
  };

  // Browser verlangen für die Erlaubnis eine Geste: einmal beim ersten Tippen fragen, danach nie wieder.
  window.addEventListener('load', () => {
    if ('Notification' in window && Notification.permission === 'granted')
      registerBackgroundUpdateCheck();
  });
  // Nicht mehr ungefragt beim ersten Tippen fragen (wirkte beim Einrichten wie Spam): Die Frage kommt als
  // Karte auf der Startseite, sobald die Reise eine Station hat (app.js renderNotifyAsk), oder per Knopf.
}

// ─── Web-Update: Fortschritt mit verbleibender Zeit ───
// Phase 1 Herunterladen: der Service Worker meldet jede fertige Datei (precache-progress); daraus
// ergibt sich Prozent und eine Schätzung der restlichen Zeit aus dem bisherigen Tempo.
// Phase 2 Anwenden: automatisch (siehe applyWebUpdate) – kurze Zeitangabe bis zum Neuladen.
function webBox() {
  let box = document.getElementById('webUpdateProgress');
  if (!box) {
    box = document.createElement('div');
    box.id = 'webUpdateProgress';
    box.className = 'update-progress';
    box.setAttribute('role', 'status');
    box.innerHTML =
      '<div class="update-progress-head"><b></b><span class="update-progress-pct"></span></div>' +
      `<div class="update-progress-bar is-indeterminate" role="progressbar" aria-label="${_t('pwa.webUpdateFortschritt.updateFortschritt')}" aria-valuemin="0" aria-valuemax="100"><div></div></div>` +
      `<div class="update-progress-foot"><small class="update-progress-size"></small><button type="button" class="update-progress-later">${_t('pwa.webUpdateFortschritt.spaeter')}</button></div>`;
    box.querySelector('.update-progress-later').addEventListener('click', () => box.remove());
    document.body.appendChild(box);
  }
  return box;
}
function fmtSeconds(sec) {
  if (sec < 60) return _t('rest2.dict.caSek', { n: Math.max(1, Math.round(sec)) });
  return _t('rest2.dict.caMin', { n: Math.ceil(sec / 60) });
}
// Prozent: „50 %“ (de), „50%“ (en, ja)
const pctText = (pct) =>
  pct + (typeof getLanguage === 'function' && getLanguage() !== 'de' ? '%' : ' %');
function setWebBar(box, pct) {
  const bar = box.querySelector('.update-progress-bar');
  bar.classList.remove('is-indeterminate');
  bar.firstChild.style.width = pct + '%';
  bar.setAttribute('aria-valuenow', String(pct));
  box.querySelector('.update-progress-pct').textContent = pctText(pct);
}
function webProgressStart() {
  const box = webBox();
  box.querySelector('b').textContent = _t('pwa.webUpdateFortschritt.updateWirdHeruntergeladen');
  box.querySelector('.update-progress-pct').textContent = '';
  box.querySelector('.update-progress-size').textContent = _t(
    'pwa.webUpdateFortschritt.zeitWirdGeschaetzt',
  );
  box.querySelector('.update-progress-bar').classList.add('is-indeterminate');
  box.querySelector('.update-progress-bar').firstChild.style.width = '';
  box.querySelector('.update-progress-bar').removeAttribute('aria-valuenow');
}
function webProgressUpdate(d) {
  const box = webBox();
  const pct = Math.round((d.done / d.total) * 100);
  const elapsed = (Date.now() - d.startedAt) / 1000;
  box.querySelector('b').textContent = _t('pwa.webUpdateFortschritt.updateWirdHeruntergeladen');
  setWebBar(box, pct);
  const left = d.done > 0 && elapsed > 0 ? (elapsed / d.done) * (d.total - d.done) : null;
  box.querySelector('.update-progress-size').textContent =
    d.done >= d.total
      ? _t('pwa.webUpdateFortschritt.fertig')
      : left == null
        ? _t('pwa.webUpdateFortschritt.zeitWirdGeschaetzt')
        : _t('pwa.webUpdateFortschritt.nochLeftDoneVonTotal', {
            left: fmtSeconds(left),
            done: d.done,
            total: d.total,
          });
}
function webProgressReady() {
  const box = webBox();
  box.querySelector('b').textContent = _t('pwa.webUpdateFortschritt.updateBereit');
  setWebBar(box, 100);
  box.querySelector('.update-progress-size').textContent = _t(
    'pwa.webUpdateFortschritt.wirdUebernommenSobaldDuMit',
  );
}
// Beim Anwenden: Zeit bis zum Neuladen (wird mit controllerchange beendet)
function webApplyStart() {
  const box = webBox(),
    SECONDS = 3;
  box.querySelector('b').textContent = _t('pwa.webUpdateFortschritt.updateWirdAngewendet');
  box.querySelector('.update-progress-bar').classList.remove('is-indeterminate');
  const t0 = Date.now();
  const tick = () => {
    if (!document.body.contains(box)) return;
    const left = SECONDS - (Date.now() - t0) / 1000;
    setWebBar(box, Math.min(99, Math.round((1 - Math.max(0, left) / SECONDS) * 100)));
    box.querySelector('.update-progress-size').textContent =
      left > 0.2
        ? _t('pwa.webUpdateFortschritt.neustartInLeft', { left: fmtSeconds(left) })
        : _t('pwa.webUpdateFortschritt.gleichGeschafft');
    if (left > -3) setTimeout(tick, 150);
  };
  tick();
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    const d = e.data || {};
    if (!navigator.serviceWorker.controller) return; // Erstinstallation: kein Update-Hinweis
    if (d.type === 'precache-progress') webProgressUpdate(d);
    else if (d.type === 'precache-done') webProgressReady();
  });
}
window.__webUpdate = {
  start: webProgressStart,
  update: webProgressUpdate,
  ready: webProgressReady,
  apply: webApplyStart,
}; // für Tests

// Web-Updates werden automatisch übernommen (wie bei einer normalen Website): Ist die neue Version
// geladen, schaltet die Seite sofort um und lädt neu. Tippt man gerade etwas oder ist ein Dialog offen,
// wartet sie, bis man fertig ist oder die App in den Hintergrund geht – so geht keine Eingabe verloren.
function userBusy() {
  if (document.querySelector('dialog[open]')) return true;
  var a = document.activeElement;
  return !!(a && (a.matches('input, textarea, select') || a.isContentEditable));
}
var updateTimer = null;
function applyWebUpdate(reg) {
  if (!reg.waiting) return;
  clearInterval(updateTimer);
  updateTimer = null;
  localStorage.setItem('pendingUpdateFrom', self.APP_VERSION);
  webApplyStart();
  reg.waiting.postMessage({ type: 'SKIP_WAITING' });
}
function showUpdateToast(reg) {
  if (!reg.waiting) return;
  if (document.visibilityState === 'hidden' || !userBusy()) {
    applyWebUpdate(reg);
    return;
  }
  webProgressReady();
  if (updateTimer) return;
  updateTimer = setInterval(function () {
    if (!userBusy()) applyWebUpdate(reg);
  }, 2000);
  document.addEventListener('visibilitychange', function onHide() {
    if (document.visibilityState !== 'hidden') return;
    document.removeEventListener('visibilitychange', onHide);
    applyWebUpdate(reg);
  });
}

function waitInstalled(sw) {
  if (!sw) return Promise.resolve(null);
  if (sw.state === 'installed') return Promise.resolve(sw);
  return new Promise(function (resolve) {
    sw.addEventListener('statechange', function on() {
      if (sw.state === 'installed' || sw.state === 'redundant') {
        sw.removeEventListener('statechange', on);
        resolve(sw.state === 'installed' ? sw : null);
      }
    });
  });
}

// ─── Android-App: Update-Prüfung über GitHub-Releases (APK als Anhang) ───
// Jede Release hat eine APK. Ist die Release-Version neuer als die installierte, erscheint ein
// Hinweis, der die APK im Browser lädt. Installieren bestätigt der Nutzer selbst (Android-Vorgabe).
const APK_RELEASES_API = 'https://api.github.com/repos/phil07/Trip_Planer/releases/latest';
function isNativeApp() {
  return !!(
    window.Capacitor &&
    window.Capacitor.isNativePlatform &&
    window.Capacitor.isNativePlatform()
  );
}
function isNewerVersion(remote, local) {
  const a = (String(remote).match(/\d+/g) || []).map(Number),
    b = (String(local).match(/\d+/g) || []).map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d > 0;
  }
  return false;
}
async function fetchApkRelease() {
  const res = await fetch(APK_RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } });
  if (!res.ok)
    throw new Error(_t('pwa.androidAppUpdate.githubAntwortetMitStatus', { status: res.status }));
  const rel = await res.json();
  const apk = (rel.assets || []).find((a) => /\.apk$/i.test(a.name));
  return { version: rel.tag_name, url: apk ? apk.browser_download_url : null };
}
function showApkUpdateToast(version, url) {
  if (document.getElementById('updateToast')) return;
  const t = document.createElement('div');
  t.id = 'updateToast';
  t.textContent = _t('pwa.androidAppUpdate.versionVersionVerfuegbarTippenZum', { version });
  t.className = 'sys-toast sys-toast--update';
  // Als Knopf bedienbar (Tastatur, Screenreader), Aussehen bleibt das der Meldung
  t.setAttribute('role', 'button');
  t.tabIndex = 0;
  const go = () => {
    t.remove();
    installApkUpdate(version, url);
  };
  t.addEventListener('click', go);
  t.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      go();
    }
  });
  document.body.appendChild(t);
}
// Lädt die APK in der App herunter und startet die Installation über den Android-Dialog.
// Fortschrittsbalken für den Update-Download. Ohne Größenangabe (bzw. bei einer älteren App ohne
// Fortschrittsmeldungen) läuft der Balken unbestimmt hin und her.
function updateProgressBox(version) {
  var box = document.getElementById('updateProgress');
  if (!box) {
    box = document.createElement('div');
    box.id = 'updateProgress';
    box.className = 'update-progress';
    box.setAttribute('role', 'status');
    box.innerHTML =
      '<div class="update-progress-head"><b></b><span class="update-progress-pct"></span></div>' +
      `<div class="update-progress-bar is-indeterminate" role="progressbar" aria-label="${_t('pwa.androidAppUpdate.downloadFortschritt')}" aria-valuemin="0" aria-valuemax="100"><div></div></div>` +
      '<small class="update-progress-size"></small>';
    document.body.appendChild(box);
  }
  box.querySelector('b').textContent = _t('pwa.androidAppUpdate.ladeVersionVersionHerunter', {
    version,
  });
  return box;
}
function mb(n) {
  return fmtDec(n / 1048576) + ' MB';
}
function setUpdateProgress(box, loaded, total) {
  var bar = box.querySelector('.update-progress-bar'),
    fill = bar.firstChild;
  if (total > 0) {
    var pct = Math.min(100, Math.round((loaded / total) * 100));
    bar.classList.remove('is-indeterminate');
    fill.style.width = pct + '%';
    bar.setAttribute('aria-valuenow', String(pct));
    box.querySelector('.update-progress-pct').textContent = pctText(pct);
    box.querySelector('.update-progress-size').textContent = _t('pwa.misc.loadedVonTotal', {
      loaded: mb(loaded),
      total: mb(total),
    });
  } else {
    box.querySelector('.update-progress-size').textContent = mb(loaded);
  }
}
function apkPlugin() {
  var C = window.Capacitor;
  try {
    if (C && C.registerPlugin) return C.registerPlugin('ApkInstaller');
  } catch (e) {
    window.softErr?.(e);
  }
  return (C && C.Plugins && C.Plugins.ApkInstaller) || null;
}
async function installApkUpdate(version, url) {
  if (!(window.Capacitor && window.Capacitor.nativePromise)) {
    window.open(url, '_blank');
    return;
  }
  var box = updateProgressBox(version),
    handle = null;
  try {
    var plugin = apkPlugin();
    if (plugin && plugin.addListener)
      handle = await plugin.addListener('downloadProgress', function (d) {
        setUpdateProgress(box, +d.loaded || 0, +d.total || 0);
      });
  } catch (e) {
    /* ohne Fortschritt: Balken bleibt unbestimmt */
  }
  try {
    await window.Capacitor.nativePromise('ApkInstaller', 'download', { url: url });
    setUpdateProgress(box, 1, 1);
    box.querySelector('b').textContent = _t('pwa.androidAppUpdate.downloadFertig');
    setTimeout(function () {
      box.remove();
    }, 1200);
    showResultToast(_t('pwa.androidAppUpdate.installationGestartetBestaetigeSieIm'), 'ok');
  } catch (e) {
    box.remove();
    showResultToast(
      _t('pwa.androidAppUpdate.updateFehlgeschlagenSlice', {
        slice: String((e && e.message) || e).slice(0, 120),
      }),
      'err',
    );
  } finally {
    try {
      handle && handle.remove && handle.remove();
    } catch (e) {
      window.softErr?.(e);
    }
  }
}
window.__updateProgress = { box: updateProgressBox, set: setUpdateProgress }; // für Tests
async function checkApkUpdateNow(btn) {
  if (btn) {
    btn.disabled = true;
    btn.classList.add('busy');
  }
  try {
    const rel = await fetchApkRelease();
    if (rel.url && isNewerVersion(rel.version, self.APP_VERSION))
      showApkUpdateToast(rel.version, rel.url);
    else
      showResultToast(
        _t('pwa.androidAppUpdate.duBistBereitsAufDer', { APP_VERSION: self.APP_VERSION }),
        'ok',
      );
  } catch (e) {
    showResultToast(
      _t('pwa.androidAppUpdate.updatePruefungFehlgeschlagenSlice', {
        slice:
          e instanceof TypeError
            ? _t('rest2.kern.keineVerbindung')
            : String((e && e.message) || e).slice(0, 120),
      }),
      'err',
    );
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.classList.remove('busy');
    }
  }
}
// Bei jedem Start (und beim Zurückkehren in die App) still prüfen; meldet sich nur, wenn es eine
// neue Version gibt – nie „bereits aktuell“. Höchstens alle 15 Minuten (GitHub-Abfragelimit).
function autoApkUpdateCheck() {
  if (!isNativeApp() || navigator.onLine === false) return;
  const last = +(localStorage.getItem('tp_apk_checked') || 0);
  if (Date.now() - last < 15 * 60 * 1000) return;
  localStorage.setItem('tp_apk_checked', String(Date.now()));
  fetchApkRelease()
    .then((rel) => {
      if (rel.url && isNewerVersion(rel.version, self.APP_VERSION))
        showApkUpdateToast(rel.version, rel.url);
    })
    .catch(() => {});
}
window.addEventListener('load', autoApkUpdateCheck);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') autoApkUpdateCheck();
});
// Native Meldungen in der App-Sprache: beim Start und bei jedem Wechsel an die Android-Hülle melden
document.addEventListener('tp:langchange', () => {
  if (isNativeApp())
    window.Capacitor.nativePromise('AppPermissions', 'setLanguage', { lang: getLanguage() }).catch(
      () => {},
    );
});
// In der App beim Start die nötigen Berechtigungen anfragen (Standort, Benachrichtigungen).
window.addEventListener('load', () => {
  if (isNativeApp())
    window.Capacitor.nativePromise('AppPermissions', 'request', {}).catch(() => {});
});

async function checkForUpdate() {
  var btn = document.getElementById('btnCheckUpdate');
  if (btn && btn.disabled) return;
  if (isNativeApp()) return checkApkUpdateNow(btn);
  if (btn) {
    btn.disabled = true;
    btn.classList.add('busy');
  }
  try {
    if (!('serviceWorker' in navigator)) {
      showResultToast(_t('pwa.androidAppUpdate.updatesNichtVerfuegbar'), 'err');
      return;
    }
    var reg = await navigator.serviceWorker.getRegistration();
    if (!reg) {
      showResultToast(_t('pwa.androidAppUpdate.keinServiceWorker'), 'err');
      return;
    }
    if (reg.waiting) {
      showUpdateToast(reg);
      return;
    }
    if (reg.installing) {
      var sw = await waitInstalled(reg.installing);
      if (sw && navigator.serviceWorker.controller) {
        showUpdateToast(reg);
        return;
      }
    }
    await reg.update();
    if (reg.waiting) {
      showUpdateToast(reg);
      return;
    }
    if (reg.installing) {
      var sw2 = await waitInstalled(reg.installing);
      if (sw2 && navigator.serviceWorker.controller) {
        showUpdateToast(reg);
        return;
      }
    }
    showResultToast(
      _t('pwa.androidAppUpdate.duBistBereitsAufDer', { APP_VERSION: self.APP_VERSION }),
      'ok',
    );
  } catch (e) {
    console.error('Update-Prüfung:', e);
    showResultToast(
      _t('pwa.androidAppUpdate.updatePruefungFehlgeschlagenSlice', {
        slice:
          e instanceof TypeError
            ? _t('rest2.kern.keineVerbindung')
            : String((e && e.message) || e).slice(0, 120),
      }),
      'err',
    );
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.classList.remove('busy');
    }
  }
}

// variant: 'ok' (Erfolg) | 'err' (Fehler)
function showResultToast(msg, variant) {
  const t = document.createElement('div');
  t.textContent = msg;
  t.className = 'sys-toast sys-toast--' + (variant === 'ok' ? 'ok' : 'err');
  // Screenreader: Erfolg höflich ansagen, Fehler sofort
  t.setAttribute('role', variant === 'ok' ? 'status' : 'alert');
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 4000);
}
