// Trip Planer – Google Drive Sync (appDataFolder)
// Läuft komplett clientseitig, nutzt Google Identity Services.
// Jede Reise hat eine eigene Datei im App-Ordner:
//   Hauptreise: trip-planer-sync.json (bisherige Datei bleibt erhalten)
//   weitere:    trip-planer-<id>.json
//
// Client-ID, Scope und Drive-Endpunkte: core/config.js.

(function () {
  'use strict';

  // Konfiguration (Client-ID, Scope, Endpunkte aus core/config.js)
  const SCOPE = TP_SYNC_SCOPE;
  const FILE_PREFIX = 'trip-planer-';
  const MAIN_FILE_NAME = 'trip-planer-sync.json';
  const META_KEY = 'tp_sync_meta'; // {enabled, lastSync, fileIds, remoteSeen, syncedHash}
  const TOKEN_KEY = 'tp_sync_token'; // {token, exp}
  const TRIPS_KEY = 'tp_trips'; // Reiseliste aus app.js
  const ACTIVE_KEY = 'tp_active_trip';
  const SNAP_PREFIX = 'tp_trip_data:';

  // Verschlüsselung (features/vault.js): Tresor-Datei mit Salt + Prüfwert, Dokumente als eigene Dateien.
  // Beide Namen beginnen bewusst nicht mit FILE_PREFIX, damit sie nie als Reise gelesen werden.
  const VAULT_FILE = 'tp-vault.json';
  const DOC_PREFIX = 'tp-doc-';
  const DOC_BASE_PREFIX = 'tp_doc_synced:'; // pro Reise: { <docId>: { h, m, f } } – zuletzt abgeglichener Stand
  const MOBILE_KEY = 'tp_doc_sync_mobile'; // '1' = Dokumente auch über mobile Daten übertragen
  const vault = () => window.tripVault;
  const hasKey = async () => !!(vault() && (await vault().hasKey()));

  // Drive API Endpunkte
  const API = TP_DRIVE_API;
  const UPLOAD = TP_DRIVE_UPLOAD;
  const METADATA = TP_DRIVE_API + '/';

  // Lokaler State
  const read = (k) => {
    try {
      return JSON.parse(localStorage.getItem(k) || 'null') || {};
    } catch {
      return {};
    }
  };
  const write = (k, v) => {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch (e) {
      window.softErr?.(e);
    }
  };

  const getMeta = () => read(META_KEY);
  const setMeta = (patch) => write(META_KEY, Object.assign(getMeta(), patch));

  const getToken = () => {
    const t = read(TOKEN_KEY);
    return t.token && t.exp > Date.now() ? t.token : null;
  };
  const setToken = (token, expiresIn) =>
    write(TOKEN_KEY, { token, exp: Date.now() + expiresIn * 1000 - 5000 });

  // Reisedaten-Schlüssel: gemeinsame Liste aus core/export-keys.js (SYNC_EXPORT_KEYS). Fehlte dort
  // einer (wie früher tp_todos), würde er nie hochgeladen und beim Übernehmen aus der Cloud gelöscht.
  const exportKeys = () => SYNC_EXPORT_KEYS;

  // App-Version aus app.js lesen (global)
  const APP_VERSION = window.APP_VERSION || 'unknown';

  const activeTripId = () => localStorage.getItem(ACTIVE_KEY) || 'main';
  const fileNameFor = (tripId) =>
    tripId === 'main' ? MAIN_FILE_NAME : FILE_PREFIX + tripId + '.json';
  function tripIdFromFileName(name) {
    if (name === MAIN_FILE_NAME) return 'main';
    const m = /^trip-planer-(.+)\.json$/.exec(name);
    return m ? m[1] : null;
  }

  // Payload zusammenbauen (Daten der aktiven Reise)
  function buildPayload() {
    const data = {};
    exportKeys().forEach((k) => {
      const v = localStorage.getItem(k);
      if (v !== null) data[k] = v;
    });
    return {
      app: 'trip-planer',
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      // Zeitpunkt der letzten echten Änderung dieser Reise auf diesem Gerät – entscheidet beim Abgleich
      changedAt: localChangedAt(activeTripId()) || new Date().toISOString(),
      data,
    };
  }
  function localChangedAt(tripId) {
    return (getMeta().localChangedAt || {})[tripId] || '';
  }
  function setLocalChangedAt(tripId, iso) {
    const m = getMeta();
    setMeta({ localChangedAt: Object.assign({}, m.localChangedAt, { [tripId]: iso }) });
  }
  // Zeitstempel eines Cloud-Stands: changedAt, bei älteren Dateien exportedAt
  const remoteChangedAt = (remote) => (remote && (remote.changedAt || remote.exportedAt)) || '';

  // Was die App selbst ergänzt (Bilder, Übersetzungen, Bewertungen, gefundene Orte …), zählt nicht als
  // Änderung – sonst gälte jeder App-Start als neuer Stand. Gezählt wird nur, was der Nutzer anfasst.
  const ACT_AUTO = [
    'imgUrl',
    'imgTried',
    'titleDe',
    'titleJa',
    'titleEn',
    'descEn',
    'descEnTried',
    'descJa',
    'descJaTried',
    'known',
    'imgWeb',
    'descDe',
    'descSrc',
    'descPuter',
    'wikidata',
    'srcV',
    'descFix',
    'badges',
    'badgesL',
    'rating',
    'ratingTried',
    'ideas',
    'ideasTried',
    'cuisine',
    'cuisineTried',
  ];
  const ACT_CRAWLED = ['desc', 'hours', 'voyage', 'site', 'type'];
  const PLACE_AUTO = ['notable', 'wikidata', 'stayHint', 'nameLat'];
  const omit = (o, keys) => {
    const r = Object.assign({}, o);
    keys.forEach((k) => delete r[k]);
    return r;
  };
  function userView(data) {
    const out = Object.assign({}, data);
    delete out.tp_fx_ccy; // Währungsrichtung dreht die App pro Gerät selbst – reine Ansichtssache
    try {
      const acts = JSON.parse(data.tp_acts || '[]');
      if (Array.isArray(acts)) {
        out.tp_acts = JSON.stringify(
          acts
            .filter(
              (a) => a && (a.manual || a.favorite || a.day || a.descEdited || a.notes || a.tripOf),
            )
            .map((a) => {
              let r = omit(a, ACT_AUTO);
              if (!a.manual)
                r = omit(r, a.descEdited ? ACT_CRAWLED.filter((k) => k !== 'desc') : ACT_CRAWLED);
              return r;
            })
            .sort((x, y) => String(x.id).localeCompare(String(y.id))),
        );
      }
    } catch (e) {
      window.softErr?.(e);
    }
    try {
      const places = JSON.parse(data.tp_places || '[]');
      if (Array.isArray(places))
        out.tp_places = JSON.stringify(
          places.map((p) => (p && typeof p === 'object' ? omit(p, PLACE_AUTO) : p)),
        );
    } catch (e) {
      window.softErr?.(e);
    }
    return out;
  }
  // Fingerabdruck der Nutzerdaten: zeigt, ob sich wirklich etwas geändert hat
  function hashData(data) {
    data = userView(data || {});
    const s = JSON.stringify(
      Object.keys(data)
        .sort()
        .map((k) => [k, data[k]]),
    );
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return String(h);
  }

  // Payload in die aktive Reise schreiben.
  // Wichtig: Die App hält die Reisedaten im Arbeitsspeicher. Nach dem Schreiben wird deshalb neu geladen –
  // ein saveData() an dieser Stelle würde den gerade geholten Stand sofort mit dem alten überschreiben.
  let reloadPending = false;
  function applyPayload(payload) {
    if (typeof validateBackup !== 'function') return false;
    // Gleiche Prüfung wie beim Import: Typen, bekannte Keys, Format
    const data = validateBackup(payload);
    if (!data) return false;
    const current = snapshotTripData();
    // Nie lokale Daten verwerfen, die im Cloud-Stand gar nicht vorkommen (z. B. ein Stand von einem
    // Gerät mit älterer App-Version ohne ToDos): diese Schlüssel bleiben wie sie sind.
    Object.keys(current).forEach((k) => {
      if (!(k in data)) data[k] = current[k];
    });
    // Bisherigen Stand sichern („Letzten Import rückgängig machen“), sofern er Stationen enthält
    let hadPlaces = false;
    try {
      hadPlaces = (JSON.parse(current.tp_places || '[]') || []).length > 0;
    } catch (e) {
      window.softErr?.(e);
    }
    if (hadPlaces) savePreImportBackup(current, _t('rest.sicherungCloud'));
    if (!writeTripData(data, current)) return false;
    try {
      localStorage.setItem('tp_onboarded', '1');
    } catch (e) {
      window.softErr?.(e);
    }
    reloadPending = true;
    return true;
  }
  function reloadIfPulled() {
    if (!reloadPending) return;
    reloadPending = false;
    notify(_t('sync.general.standAusGoogleDriveUebernommen'), 'ok');
    setTimeout(() => location.reload(), 700);
  }

  // Google GIS laden
  function loadGis() {
    return new Promise((resolve, reject) => {
      if (window.google && window.google.accounts && window.google.accounts.oauth2)
        return resolve();
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(_t('sync.general.gisKonnteNichtGeladenWerden')));
      document.head.appendChild(s);
    });
  }

  // Token anfordern
  // Meldungen als Schnellmeldung oben (showResultToast in index.html). Die Fuß-Leiste (#toast)
  // liegt im geöffneten Menü unter der Oberfläche und bleibt dort unsichtbar.
  function notify(msg, variant) {
    if (typeof window.showResultToast === 'function') window.showResultToast(msg, variant);
    else if (typeof showToast === 'function') showToast(msg);
  }
  // In der Android-App über den nativen Google-Login (native/login.js), im Browser über GIS.
  function loadNativeLogin() {
    if (window.tpNativeLogin) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/native-login.js';
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(_t('sync.general.anmeldeModulKonnteNichtGeladen')));
      document.head.appendChild(s);
    });
  }
  // Token ohne Nutzer-Aktion besorgen (Hintergrund-Sync). Android: stille Erneuerung über das
  // bereits freigegebene Konto. Browser: Google erlaubt das nur nach einem Tippen → Fehler mit Hinweis.
  class NeedsLogin extends Error {}
  let silentFails = 0;
  async function silentToken() {
    if (!window.Capacitor?.isNativePlatform?.())
      throw new NeedsLogin(_t('sync.general.googleAnmeldungAbgelaufenBitteJetzt'));
    await loadNativeLogin();
    if (!window.tpNativeLogin.silentToken)
      throw new NeedsLogin(_t('sync.general.googleAnmeldungAbgelaufenBitteJetzt'));
    const timeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error(_t('sync.general.stilleAnmeldungKeineAntwort'))), 25000),
    );
    try {
      const token = await Promise.race([
        window.tpNativeLogin.silentToken(SCOPE, TP_SYNC_CLIENT_ID),
        timeout,
      ]);
      // Gültigkeit unbekannt (evtl. schon älter) → kurz merken; ein 401 erneuert sowieso.
      setToken(token, 1800);
      silentFails = 0;
      return token;
    } catch (e) {
      silentFails++;
      throw new NeedsLogin(_t('sync.general.googleAnmeldungAbgelaufenBitteJetzt'));
    }
  }
  // interactive: vom Nutzer angestoßen (darf Kontoauswahl/Popup zeigen)
  let interactiveDepth = 0;
  // Fingerabdruck-Sperre (features/vault.js): nur bei Nutzer-Aktionen nach dem Finger fragen
  // Beim Öffnen der App (Start, Zurückkehren) darf direkt nach dem Finger gefragt werden, wenn ein anderes
  // Gerät etwas geändert hat; der Abgleich alle 10 min zeigt dann nur einen Hinweis.
  let autoPrompt = false;
  window.tripVaultPromptGate = () => interactiveDepth > 0 || autoPrompt;
  let lockedHintShown = false;
  async function obtainToken() {
    if (window.Capacitor?.isNativePlatform?.()) {
      try {
        return await silentToken();
      } catch (e) {
        if (!interactiveDepth) throw e;
      }
      return requestToken();
    }
    if (!interactiveDepth) return silentToken();
    return requestToken();
  }
  async function requestToken() {
    if (window.Capacitor?.isNativePlatform?.()) {
      const say = (msg) => notify(msg, 'ok');
      say(_t('sync.general.anmeldungModulWirdGeladen'));
      await loadNativeLogin();
      say(_t('sync.general.anmeldungGoogleWirdGeoeffnet'));
      // Ohne Antwort nach 25 Sekunden abbrechen, damit nie „nichts passiert“.
      const timeout = new Promise((_, reject) =>
        setTimeout(() => reject(new Error(_t('sync.general.keineAntwortVonGoogleNach'))), 25000),
      );
      const token = await Promise.race([
        window.tpNativeLogin.accessToken(SCOPE, TP_SYNC_CLIENT_ID),
        timeout,
      ]);
      say(_t('rest2.dict.anmeldungZugriff'));
      setToken(token, 3600);
      return token;
    }
    await loadGis();
    return new Promise((resolve, reject) => {
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: TP_SYNC_CLIENT_ID,
        scope: SCOPE,
        callback: (resp) => {
          if (resp && resp.access_token) {
            setToken(resp.access_token, resp.expires_in || 3600);
            resolve(resp.access_token);
          } else {
            reject(new Error(resp?.error || _t('sync.general.authFehlgeschlagen')));
          }
        },
        error_callback: (e) => reject(new Error(e?.type || _t('rest2.sync.anmeldungAbgebrochen'))),
      });
      client.requestAccessToken({ prompt: '' });
    });
  }

  // Drive Wrapper
  // Ratenbegrenzung (429) und Serverfehler (5xx) werden mit wachsender Pause bis zu dreimal wiederholt
  // (Retry-After wird beachtet). Netzabbrüche nur bei Anfragen, die sich gefahrlos wiederholen lassen –
  // ein erneutes POST könnte sonst eine Datei doppelt anlegen.
  const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let retryBaseMs = 800;
  async function fetchRetry(url, opts) {
    const safe = (opts.method || 'GET') !== 'POST';
    for (let attempt = 0; ; attempt++) {
      let r;
      try {
        r = await fetch(url, opts);
      } catch (e) {
        // Meldung des Browsers („Failed to fetch“) durch einen Text in der App-Sprache ersetzen; bleibt ein TypeError (transient)
        if (!safe || attempt >= 3 || navigator.onLine === false)
          throw e instanceof TypeError ? new TypeError(_t('rest2.kern.keineVerbindung')) : e;
        await sleep(retryBaseMs * 2 ** attempt);
        continue;
      }
      if (!RETRY_STATUS.has(r.status) || attempt >= 3) return r;
      const after = Number(r.headers.get('retry-after'));
      await sleep(
        Math.min(
          30000,
          after > 0 ? after * 1000 : retryBaseMs * 2 ** attempt + Math.random() * 250,
        ),
      );
    }
  }
  async function drive(url, opts = {}) {
    let token = getToken();
    if (!token) token = await obtainToken();
    const r = await fetchRetry(
      url,
      Object.assign({}, opts, {
        headers: Object.assign({ Authorization: 'Bearer ' + token }, opts.headers),
      }),
    );
    if (r.status === 401) {
      // Token ungültig
      localStorage.removeItem(TOKEN_KEY);
      token = await obtainToken();
      const r2 = await fetchRetry(
        url,
        Object.assign({}, opts, {
          headers: Object.assign({ Authorization: 'Bearer ' + token }, opts.headers),
        }),
      );
      return r2;
    }
    return r;
  }

  // Fehler mit HTTP-Status und Googles Begründung
  async function driveError(r, what) {
    const detail = await r
      .json()
      .then((j) => j?.error?.message)
      .catch(() => '');
    return new Error(
      _t('sync.general.whatFehlgeschlagenStatusP', {
        what,
        status: r.status,
        p: detail ? ': ' + detail : '',
      }),
    );
  }

  // Datei im App-Ordner suchen
  async function findFile(name) {
    const q = encodeURIComponent(`name='${name}' and trashed=false`);
    const r = await drive(`${API}?q=${q}&spaces=appDataFolder&fields=files(id,name,modifiedTime)`);
    if (!r.ok) throw await driveError(r, _t('rest2.sync.driveAbfragen'));
    const j = await r.json();
    return j.files && j.files[0] ? j.files[0] : null;
  }

  // Änderungszeit einer Datei
  async function fileModified(fileId) {
    const r = await drive(`${METADATA}${fileId}?fields=modifiedTime`);
    if (!r.ok) throw await driveError(r, _t('rest2.sync.driveAbfragen'));
    return (await r.json()).modifiedTime;
  }

  // Reisedaten vor dem Hochladen verschlüsseln, sobald ein Sync-Passwort eingerichtet ist.
  // Die Kennung (rev, changedAt, empty) bleibt lesbar: daran erkennt jedes Gerät ohne Schlüssel,
  // ob sich etwas getan hat und in welche Richtung abgeglichen werden muss.
  const newRev = () => {
    const b = new Uint8Array(9);
    crypto.getRandomValues(b);
    return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  };
  const noPlaces = (d) => {
    try {
      return !(JSON.parse((d || {}).tp_places || '[]') || []).length;
    } catch (e) {
      return true;
    }
  };
  async function sealPayload(payload) {
    const label = {
      app: 'trip-planer',
      version: payload.version,
      exportedAt: payload.exportedAt,
      changedAt: payload.changedAt || payload.exportedAt,
      rev: payload.rev || newRev(),
      empty: noPlaces(payload.data),
    };
    if (!(await hasKey())) return Object.assign(label, { data: payload.data });
    const box = await vault().encryptJson(payload.data);
    return Object.assign(label, { enc: box.v || 1 }, box);
  }
  async function openPayload(remote) {
    if (!remote || !remote.enc) return remote;
    if (!(await hasKey())) {
      const e = new Error(_t('sync.general.dieCloudDatenSindVerschluesselt'));
      e.code = 'need-password';
      throw e;
    }
    return {
      app: 'trip-planer',
      version: remote.version,
      exportedAt: remote.exportedAt,
      changedAt: remote.changedAt,
      rev: remote.rev,
      data: await vault().decryptJson(remote),
    };
  }

  // Rohinhalt einer Datei (leer = null, z. B. wenn ein früherer Upload abgebrochen ist)
  async function downloadBytes(fileId) {
    const r = await drive(`${METADATA}${fileId}?alt=media`);
    if (!r.ok) throw await driveError(r, _t('rest2.sync.herunterladen'));
    const buf = new Uint8Array(await r.arrayBuffer());
    return buf.length ? buf : null;
  }
  async function downloadJson(fileId) {
    const buf = await downloadBytes(fileId);
    if (!buf) return null;
    try {
      return JSON.parse(new TextDecoder().decode(buf));
    } catch (e) {
      return null;
    }
  }
  // Reisedatei herunterladen und bei Bedarf entschlüsseln
  async function downloadFile(fileId) {
    return openPayload(await downloadJson(fileId));
  }

  // Datei anlegen oder aktualisieren: erst Metadaten (nur beim Anlegen), dann der Inhalt.
  // Ohne parents landet die Datei außerhalb des App-Ordners, und drive.appdata darf dort nicht schreiben.
  async function putFile(name, body, type, fileId) {
    if (!fileId) {
      const r = await drive(API + '?fields=id', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, parents: ['appDataFolder'] }),
      });
      if (!r.ok) throw await driveError(r, _t('rest2.sync.erstellen'));
      fileId = (await r.json()).id;
    }
    const r = await drive(`${UPLOAD}/${fileId}?uploadType=media&fields=id,modifiedTime`, {
      method: 'PATCH',
      headers: { 'Content-Type': type },
      body,
    });
    if (!r.ok) throw await driveError(r, _t('rest2.sync.hochladen'));
    return await r.json();
  }
  async function writeFile(tripId, payload, fileId) {
    const sealed = await sealPayload(payload);
    const r = await putFile(
      fileNameFor(tripId),
      JSON.stringify(sealed),
      'application/json',
      fileId,
    );
    r.rev = sealed.rev;
    return r;
  }
  // Alle Dateien im App-Ordner, deren Name den Text enthält (mit Blättern)
  async function listFiles(contains) {
    const q = encodeURIComponent(`name contains '${contains}' and trashed=false`);
    const out = [];
    let page = '';
    do {
      const r = await drive(
        `${API}?q=${q}&spaces=appDataFolder&pageSize=1000&fields=nextPageToken,files(id,name,modifiedTime)${page ? '&pageToken=' + encodeURIComponent(page) : ''}`,
      );
      if (!r.ok) throw await driveError(r, _t('rest2.sync.driveAbfragen'));
      const j = await r.json();
      out.push(...(j.files || []));
      page = j.nextPageToken || '';
    } while (page);
    return out;
  }

  // Merkt sich pro Reise: Datei-ID, zuletzt gesehene Änderungszeit in Drive, Fingerabdruck
  function rememberFile(tripId, fileId, modifiedTime, data, rev) {
    const m = getMeta();
    setMeta({
      syncedRev: Object.assign({}, m.syncedRev, { [tripId]: rev || '' }),
      fileIds: Object.assign({}, m.fileIds, { [tripId]: fileId }),
      remoteSeen: Object.assign({}, m.remoteSeen, { [tripId]: modifiedTime }),
      syncedHash: Object.assign({}, m.syncedHash, { [tripId]: hashData(data) }),
      lastSync: new Date().toISOString(),
    });
  }

  async function pullRemote(tripId, fileId, remoteModified, remote) {
    if (!applyPayload(remote)) throw new Error(_t('sync.general.ungueltigeDateiInGoogleDrive'));
    setLocalChangedAt(tripId, remoteChangedAt(remote) || new Date().toISOString());
    rememberFile(tripId, fileId, remoteModified, buildPayload().data, remote.rev);
    reloadIfPulled();
    return { action: 'pulled' };
  }

  async function pushLocal(tripId, fileId, local) {
    const updated = await writeFile(tripId, local, fileId);
    rememberFile(tripId, fileId, updated.modifiedTime, local.data, updated.rev);
    return { action: 'pushed' };
  }

  // Sync der aktiven Reise
  // Läufe nacheinander (manuell + automatisch), sonst könnten zwei gleichzeitig eine Datei anlegen
  let syncChain = Promise.resolve();
  function syncNow(opts = {}) {
    const run = syncChain.then(() => syncNowLocked(opts));
    syncChain = run.catch(() => {});
    return run;
  }
  async function syncNowLocked(opts = {}) {
    if (opts.interactive) interactiveDepth++;
    try {
      const r = await syncNowInner(opts);
      setMeta({ authExpired: false, lastError: '' });
      return r;
    } catch (e) {
      setMeta(
        e instanceof NeedsLogin
          ? { authExpired: true }
          : { lastError: String(e.message || e).slice(0, 160), lastErrorLang: getLanguage() },
      );
      throw e;
    } finally {
      if (opts.interactive) interactiveDepth--;
    }
  }
  async function syncNowInner({ interactive = false } = {}) {
    if (!TP_SYNC_CLIENT_ID) throw new Error(_t('sync.general.clientIdNichtGesetzt'));

    await ensureKeypair();
    const tripId = activeTripId();
    const m = getMeta();
    const local = buildPayload();
    const localHash = hashData(local.data);
    // Ohne gemerkten Fingerabdruck weiß die App nicht, was sich geändert hat -> als geändert behandeln
    const localChanged = (m.syncedHash || {})[tripId] !== localHash;

    let fileId = (m.fileIds || {})[tripId] || null;
    if (!fileId) {
      const found = await findFile(fileNameFor(tripId));
      if (!found) {
        const created = await writeFile(tripId, local, null);
        rememberFile(tripId, created.id, created.modifiedTime, local.data, created.rev);
        return { action: 'created' };
      }
      fileId = found.id;
    }

    const remoteModified = await fileModified(fileId);
    const remoteChanged = (m.remoteSeen || {})[tripId] !== remoteModified;
    const seen = () =>
      setMeta({
        remoteSeen: Object.assign({}, getMeta().remoteSeen, { [tripId]: remoteModified }),
        lastSync: new Date().toISOString(),
      });

    if (!remoteChanged && !localChanged) return { action: 'unchanged' };
    // Nur die lesbare Kennung holen – Entschlüsseln (Finger/Passwort) erst, wenn wirklich übernommen wird
    const raw = await downloadJson(fileId);
    if (!raw || raw.app !== 'trip-planer' || !(raw.enc || raw.data))
      return pushLocal(tripId, fileId, local); // leere/kaputte Datei ersetzen
    const rawEmpty = 'empty' in raw ? !!raw.empty : raw.data ? noPlaces(raw.data) : false;
    const pull = async () => {
      const remote = await openPayload(raw);
      if (!remote || !remote.data) return pushLocal(tripId, fileId, local);
      // Inhaltlich gleich (z. B. nur neu verschlüsselt): nichts übernehmen
      if (hashData(remote.data) === localHash) {
        rememberFile(tripId, fileId, remoteModified, local.data, remote.rev);
        return { action: 'unchanged' };
      }
      return pullRemote(tripId, fileId, remoteModified, remote);
    };

    // Datei in Drive ist noch genau der Stand, den dieses Gerät zuletzt abgeglichen hat
    const sameRev = raw.rev && raw.rev === (m.syncedRev || {})[tripId];
    if (!remoteChanged || sameRev) {
      if (!localChanged) {
        seen();
        return { action: 'unchanged' };
      }
      // Lokal leer: nie einen leeren Stand über einen gefüllten in der Cloud schreiben
      if (noPlaces(local.data) && !rawEmpty) return pull();
      return pushLocal(tripId, fileId, local);
    }
    if (!localChanged) return pull();

    // Beide Seiten geändert: der neuere Stand gewinnt (Zeitstempel der letzten Änderung, lesbar in der Kennung).
    // Leeres Gerät (keine Stationen) übernimmt immer den Cloud-Stand.
    if (noPlaces(local.data) && !rawEmpty) return pull();
    // Ohne gemerkte Änderungszeit (z. B. Stand von vor diesem Update) gilt der Cloud-Stand als neuer
    const lt = Date.parse(localChangedAt(tripId)) || 0,
      rt = Date.parse(remoteChangedAt(raw)) || 0;
    return lt > rt ? pushLocal(tripId, fileId, local) : pull();
  }

  // Reisen übernehmen, die es nur in Drive gibt (z. B. auf einem neuen Gerät)
  async function importRemoteTrips() {
    const files = await listFiles(FILE_PREFIX);

    let trips = [];
    try {
      trips = JSON.parse(localStorage.getItem(TRIPS_KEY) || '[]') || [];
    } catch (e) {
      window.softErr?.(e);
    }
    const known = new Set(trips.map((t) => t.id));

    let count = 0,
      lockedLater = null;
    for (const f of files) {
      const tripId = tripIdFromFileName(f.name);
      if (!tripId || known.has(tripId)) continue;
      let remote = null;
      try {
        remote = await downloadFile(f.id);
      } catch (e) {
        if (e.code === 'locked') {
          lockedLater = e;
          continue;
        }
        if (e.code !== 'need-password' && e.code !== 'bad-key') throw e;
      }
      if (!remote || remote.app !== 'trip-planer' || !remote.data) continue;
      const name = (remote.data.tp_tripname || '').trim() || _t('rest.reiseAusDrive');
      trips.push({ id: tripId, name, created: remote.exportedAt || new Date().toISOString() });
      // Der Stand aus Drive wird der gespeicherte Stand dieser Reise
      localStorage.setItem(SNAP_PREFIX + tripId, JSON.stringify(remote.data));
      rememberFile(tripId, f.id, f.modifiedTime, remote.data, remote.rev);
      known.add(tripId);
      count++;
    }
    if (count) localStorage.setItem(TRIPS_KEY, JSON.stringify(trips));
    if (lockedLater) throw lockedLater;
    return count;
  }

  // Datei einer Reise in Drive löschen (beim Löschen der Reise)
  async function deleteRemote(tripId) {
    const m = getMeta();
    const fileId = (m.fileIds || {})[tripId];
    if (!fileId) return;
    const r = await drive(`${METADATA}${fileId}`, { method: 'DELETE' });
    if (!r.ok && r.status !== 404) throw await driveError(r, _t('rest.loeschen'));
    const fileIds = Object.assign({}, m.fileIds);
    const remoteSeen = Object.assign({}, m.remoteSeen);
    const syncedHash = Object.assign({}, m.syncedHash),
      syncedRev = Object.assign({}, m.syncedRev);
    delete fileIds[tripId];
    delete remoteSeen[tripId];
    delete syncedHash[tripId];
    delete syncedRev[tripId];
    setMeta({ fileIds, remoteSeen, syncedHash, syncedRev });
    // Dokumente der Reise ebenfalls aus Drive entfernen
    try {
      for (const f of await listFiles(DOC_PREFIX + tripId + '-'))
        await drive(`${METADATA}${f.id}`, { method: 'DELETE' });
      localStorage.removeItem(DOC_BASE_PREFIX + tripId);
    } catch (e) {
      window.softErr?.(e);
    }
  }

  // ─── Verschlüsselung einrichten ──────────────────────────────────────────────
  // Erstes Gerät: Passwort festlegen, Tresor-Datei anlegen, vorhandene Cloud-Daten verschlüsseln.
  // Weiteres Gerät: Passwort eingeben und gegen die Tresor-Datei prüfen.
  async function setupVault() {
    if (!vault() || !vault().supported())
      throw new Error(_t('sync.general.verschluesselungWirdVonDiesemBrowser'));
    const found = await findFile(VAULT_FILE);
    const meta = found ? await downloadJson(found.id) : null;
    if (meta && meta.salt) {
      for (;;) {
        const pw = await vault().askPassword({
          title: _t('sync.general.syncPasswortEingeben'),
          action: _t('sync.general.entsperren'),
          hint: _t('sync.general.deineCloudDatenSindVerschluesselt'),
        });
        if (!pw) return false;
        try {
          await vault().unlock(pw, meta);
          break;
        } catch (e) {
          notify(e.message, 'err');
        }
      }
    } else {
      const pw = await vault().askPassword({
        title: _t('sync.general.syncPasswortFestlegen'),
        action: _t('sync.general.verschluesselungEinschalten'),
        confirm: true,
        hint: _t('sync.general.mitDiesemPasswortWerdenReisedaten'),
      });
      if (!pw) return false;
      const created = await vault().create(pw);
      await putFile(
        VAULT_FILE,
        JSON.stringify(created),
        'application/json',
        found ? found.id : null,
      );
    }
    await encryptRemoteTrips();
    return true;
  }
  // Alle noch unverschlüsselten Reisedateien in Drive durch verschlüsselte ersetzen.
  async function encryptRemoteTrips() {
    const active = activeTripId();
    for (const f of await listFiles(FILE_PREFIX)) {
      const tripId = tripIdFromFileName(f.name);
      if (!tripId) continue;
      const raw = await downloadJson(f.id);
      if (!raw || raw.enc || raw.app !== 'trip-planer' || !raw.data) continue;
      const updated = await putFile(
        f.name,
        JSON.stringify(await sealPayload(raw)),
        'application/json',
        f.id,
      );
      // Die Datei hat sich nur in der Form geändert: als gesehen merken, damit kein unnötiger Abgleich folgt.
      const m = getMeta();
      if (tripId !== active && (m.remoteSeen || {})[tripId] === f.modifiedTime) {
        setMeta({
          remoteSeen: Object.assign({}, m.remoteSeen, { [tripId]: updated.modifiedTime }),
        });
      }
    }
    // Aktive Reise: beim nächsten Abgleich neu bewerten
    const m = getMeta(),
      syncedHash = Object.assign({}, m.syncedHash);
    delete syncedHash[active];
    setMeta({ syncedHash });
  }
  // Fingerabdruck (Android-App): Sync-Passwort einmal eingeben, danach entsperrt der Finger.
  async function enableBiometric() {
    const found = await findFile(VAULT_FILE);
    const meta = found ? await downloadJson(found.id) : null;
    if (!meta || !meta.salt) throw new Error(_t('sync.general.keineTresorDateiInGoogle'));
    for (;;) {
      const pw = await vault().askPassword({
        title: _t('sync.general.syncPasswortBestaetigen'),
        action: _t('sync.misc.weiter'),
        bio: false,
        hint: _t('sync.general.gibEinmalDeinSyncPasswort'),
      });
      if (!pw) return false;
      try {
        await vault().enableBiometric(pw, meta);
        return true;
      } catch (e) {
        if (e.code === 'bad-key') {
          notify(_t('sync.general.falschesPasswort'), 'err');
          continue;
        }
        throw e;
      }
    }
  }
  // Nach dem Verbinden: gibt es schon einen Tresor in Drive, aber kein Passwort auf diesem Gerät, danach fragen.
  async function ensureVaultKey() {
    if (!vault() || (await hasKey())) return;
    const found = await findFile(VAULT_FILE);
    if (found) await setupVault();
  }

  // Schlüsselpaar mit der Tresor-Datei abgleichen (einmal pro Sitzung): öffentlicher Schlüssel zum
  // Hochladen ohne Rückfrage. Ältere Tresore bekommen ihr Schlüsselpaar, sobald das Gerät entsperrt ist.
  let keypairDone = false;
  async function ensureKeypair() {
    if (keypairDone || !vault() || !vault().ensureKeypair || !(await hasKey())) return;
    try {
      const found = await findFile(VAULT_FILE);
      const meta = found ? await downloadJson(found.id) : null;
      if (!meta || !meta.salt) return;
      const updated = await vault().ensureKeypair(meta);
      if (updated) await putFile(VAULT_FILE, JSON.stringify(updated), 'application/json', found.id);
      keypairDone = await vault().canSealSilently();
    } catch (e) {
      console.warn('Schlüsselpaar', e && e.message);
    }
  }

  // ─── Dokumente abgleichen (nur mit Sync-Passwort) ────────────────────────────
  // Jedes Dokument ist eine eigene verschlüsselte Datei tp-doc-<Reise>-<Dokument>.bin.
  // base merkt sich pro Reise den zuletzt abgeglichenen Stand, damit Löschungen auf beiden Seiten erkannt
  // werden. Ein Durchlauf gleicht ALLE Reisen ab – nicht nur die geöffnete. Der Stand wird nach jedem
  // einzelnen Dokument gespeichert: Bricht der Abgleich ab (Netz weg, App geschlossen), setzt der nächste
  // dort fort und lädt bereits übertragene Dateien nicht erneut hoch.
  const docsApi = () => window.documentsFeature && window.documentsFeature.sync;
  const onMobileData = () => {
    const c = navigator.connection;
    return !!(c && (c.type === 'cellular' || c.saveData));
  };
  const docsAllowed = () => !onMobileData() || localStorage.getItem(MOBILE_KEY) === '1';
  const docDbName = (tripId) => (tripId === 'main' ? 'jp26_documents' : 'jp26_documents_' + tripId);
  // Alle Reisen dieses Geräts (Liste aus app.js, die geöffnete immer dabei)
  function localTrips() {
    let list = [];
    try {
      list = JSON.parse(localStorage.getItem(TRIPS_KEY) || '[]') || [];
    } catch (e) {
      list = [];
    }
    const out = list
      .filter((t) => t && typeof t.id === 'string')
      .map((t) => ({ id: t.id, name: String(t.name || _t('rest.reise')) }));
    const active = activeTripId();
    if (!out.some((t) => t.id === active))
      out.unshift({ id: active, name: localStorage.getItem('tp_tripname') || _t('rest.reise') });
    return out;
  }
  let docsRunning = null,
    docsAgain = false;
  function syncDocs() {
    if (docsRunning) {
      docsAgain = true;
      return docsRunning;
    }
    setMeta({ docsBusy: true });
    docsRunning = syncDocsNow().finally(() => {
      docsRunning = null;
      setMeta({ docsBusy: false });
      try {
        window.updateSyncUI?.();
      } catch (e) {
        window.softErr?.(e);
      }
      if (docsAgain) {
        docsAgain = false;
        syncDocs().catch(() => {});
      }
    });
    return docsRunning;
  }
  // Netzabbruch: zählt als „ausstehend“ (nächster Lauf setzt fort). Server- und Ratenfehler, die auch nach den
  // Wiederholungen bleiben, zählen als „fehlgeschlagen“.
  const transient = (e) => e instanceof TypeError;
  async function syncDocsNow() {
    const api = docsApi();
    if (!api || !getMeta().enabled) return { skipped: 'off' };
    // Ohne Tresor wird nie etwas hochgeladen – Dokumente gehen nur verschlüsselt nach Drive.
    if (!(await hasKey())) {
      setMeta({
        docsInfo: _t('sync.general.dokumenteNichtGesichertSyncPasswort'),
        docsState: 'nokey',
      });
      return { skipped: 'nokey' };
    }
    if (!docsAllowed()) {
      setMeta({ docsInfo: _t('sync.general.dokumenteWartenAufWlan'), docsState: 'pending' });
      return { skipped: 'mobile' };
    }
    const startedAt = new Date().toISOString(),
      startTrip = activeTripId();
    const trips = localTrips(),
      perTrip = {};
    let up = 0,
      down = 0,
      failed = 0,
      pending = 0,
      total = 0,
      aborted = false;
    for (const trip of trips) {
      if (activeTripId() !== startTrip) {
        aborted = true;
        break;
      } // Reise gewechselt: nächster Lauf übernimmt
      const r = await syncTripDocs(api, trip.id, trip.id === startTrip);
      perTrip[trip.id] = {
        name: trip.name,
        docs: r.docs,
        failed: r.failed,
        pending: r.pending,
        at: new Date().toISOString(),
      };
      up += r.up;
      down += r.down;
      failed += r.failed;
      pending += r.pending;
      total += r.docs;
      if (r.fatal) {
        aborted = true;
        setMeta(
          Object.assign(
            { docsTrips: perTrip, docsState: 'pending' },
            r.fatal instanceof NeedsLogin ? { authExpired: true } : {},
          ),
        );
        throw r.fatal;
      }
    }
    const okTrips = Object.values(perTrip).filter((t) => !t.failed && !t.pending).length;
    const complete = !aborted && !failed && !pending;
    const m = getMeta();
    setMeta({
      docsTrips: perTrip,
      docsState: complete ? 'ok' : failed ? 'error' : 'pending',
      docsTotal: total,
      docsPending: pending + failed,
      docsTripCount: trips.length,
      docsOkTrips: okTrips,
      // „Vollständig“ nur, wenn in diesem Lauf alle Reisen ohne Fehler durchliefen und seitdem nichts geändert wurde
      docsFullAt:
        complete && !(m.docsDirtyAt && m.docsDirtyAt > startedAt)
          ? new Date().toISOString()
          : m.docsFullAt || '',
      docsDirtyAt:
        complete && !(m.docsDirtyAt && m.docsDirtyAt > startedAt) ? '' : m.docsDirtyAt || '',
      docsInfo: complete
        ? _t('sync.general.totalDokumentPAusN', {
            total,
            p: total === 1 ? '' : _t('app.plural.e'),
            n: trips.length,
            p2: trips.length === 1 ? '' : _t('app.plural.n'),
          })
        : _t('sync.general.pVonTotalDokumentEn', { p: pending + failed, total }),
    });
    // Reisedaten nicht geöffneter Reisen, die hier noch nicht hochgeladen sind, mitnehmen
    try {
      await pushInactiveTrips();
    } catch (e) {
      console.warn('Reisen abgleichen:', e && e.message);
    }
    return { up, down, failed, pending, trips: trips.length };
  }
  async function syncTripDocs(api, tripId, isActive) {
    const res = { up: 0, down: 0, failed: 0, pending: 0, docs: 0, fatal: null };
    const store =
      isActive && api.tripStore
        ? await api.tripStore(api.dbName)
        : api.tripStore
          ? await api.tripStore(docDbName(tripId))
          : null;
    if (!store) return res;
    const prefix = DOC_PREFIX + tripId + '-',
      baseKey = DOC_BASE_PREFIX + tripId;
    const base = read(baseKey);
    const local = new Map((await store.list()).map((d) => [d.id, d.h]));
    const remote = new Map();
    (await listFiles(prefix)).forEach((f) => {
      if (f.name.endsWith('.bin')) remote.set(f.name.slice(prefix.length, -4), f);
    });
    const next = Object.assign({}, base);
    const save = () => write(baseKey, next);
    let changedLocal = false;
    const upload = async (id, fileId) => {
      const d = await store.get(id);
      if (!d) return;
      const body = await vault().encryptBytes(await vault().packDoc(d));
      const r = await putFile(prefix + id + '.bin', body, 'application/octet-stream', fileId);
      next[id] = { h: local.get(id), m: r.modifiedTime, f: r.id };
      res.up++;
    };
    const download = async (id, f) => {
      const bytes = await downloadBytes(f.id);
      if (!bytes) return false;
      const { doc } = vault().unpackDoc(await vault().decryptBytes(bytes));
      doc.id = id;
      next[id] = { h: await store.put(doc), m: f.modifiedTime, f: f.id };
      res.down++;
      changedLocal = true;
      return true;
    };
    // Lassen sich hier Dokumente nicht entschlüsseln, fehlen sie in `local` – dann nie in Drive löschen.
    const unsure = store.unreadable > 0;
    for (const id of new Set([...local.keys(), ...remote.keys()])) {
      if (isActive && activeTripId() !== tripId) break; // Reise gewechselt
      const b = base[id],
        f = remote.get(id),
        has = local.has(id);
      try {
        if (has && !f) {
          // In der Cloud gelöscht: nur übernehmen, wenn das Dokument hier seitdem nicht geändert wurde – sonst wieder hochladen.
          if (b && local.get(id) === b.h) {
            await store.remove(id);
            delete next[id];
            changedLocal = true;
          } else await upload(id, null);
        } else if (!has && f) {
          if (b && !unsure && b.m === f.modifiedTime) {
            // hier gelöscht, in der Cloud unverändert → dort löschen
            const r = await drive(`${METADATA}${f.id}`, { method: 'DELETE' });
            if (!r.ok && r.status !== 404) throw await driveError(r, _t('rest.loeschen'));
            delete next[id];
          } else if (b && unsure) {
            res.pending++;
          } // evtl. nur nicht lesbar: nichts löschen, später erneut
          else if (!(await download(id, f))) {
            // neu in der Cloud oder dort geändert → übernehmen
            if (!b) {
              const r = await drive(`${METADATA}${f.id}`, { method: 'DELETE' });
              if (!r.ok && r.status !== 404) throw await driveError(r, _t('rest.loeschen'));
            } // leere Datei aufräumen
          }
        } else if (has && f) {
          if (!b || local.get(id) !== b.h)
            await upload(id, f.id); // neu oder hier geändert (bei Konflikt gewinnt dieses Gerät, Inhalt ist unveränderlich)
          else if (b.m !== f.modifiedTime) {
            if (!(await download(id, f))) await upload(id, f.id);
          } // in der Cloud geändert
        }
      } catch (e) {
        if (e instanceof NeedsLogin || e.code === 'need-password' || e.code === 'locked') {
          res.fatal = e;
          save();
          break;
        }
        if (transient(e)) res.pending++;
        else res.failed++;
        console.warn(
          'Dokument-Sync fehlgeschlagen:',
          e && e.message ? String(e.message).slice(0, 120) : _t('sync.general.fehler'),
        );
      }
      save(); // nach jedem Dokument: fortsetzbar
    }
    save();
    res.docs = new Set([...local.keys()].concat(Object.keys(next))).size;
    if (changedLocal && store.live) api.refresh();
    return res;
  }
  // Reisedaten nicht geöffneter Reisen hochladen, wenn ihr gespeicherter Stand hier neuer ist als der zuletzt
  // abgeglichene – aber nur, wenn sich die Datei in Drive seitdem nicht geändert hat (sonst beim Öffnen der Reise abgleichen).
  async function pushInactiveTrips() {
    const active = activeTripId();
    for (const t of localTrips()) {
      if (t.id === active) continue;
      let data = null;
      try {
        data = JSON.parse(localStorage.getItem(SNAP_PREFIX + t.id) || 'null');
      } catch (e) {
        data = null;
      }
      if (!data || typeof data !== 'object') continue;
      const m = getMeta();
      if ((m.syncedHash || {})[t.id] === hashData(data)) continue;
      let fileId = (m.fileIds || {})[t.id] || null;
      if (fileId) {
        const mod = await fileModified(fileId).catch(() => null);
        if (!mod || mod !== (m.remoteSeen || {})[t.id]) continue;
      } else if (await findFile(fileNameFor(t.id))) continue;
      const payload = {
        app: 'trip-planer',
        version: APP_VERSION,
        exportedAt: new Date().toISOString(),
        changedAt: localChangedAt(t.id) || new Date().toISOString(),
        data,
      };
      const r = await writeFile(t.id, payload, fileId);
      rememberFile(t.id, r.id || fileId, r.modifiedTime, data, r.rev);
    }
  }

  // Alte Einzeldatei aus Stufe 1 in die neue Struktur übernehmen
  (function migrateMeta() {
    const m = getMeta();
    if (m.docsBusy) setMeta({ docsBusy: false }); // App während eines Abgleichs geschlossen
    if (m.fileId) {
      setMeta({ fileIds: Object.assign({ main: m.fileId }, m.fileIds), fileId: null });
    }
  })();

  // UI Helper
  // Zustand des Abgleichs mit Text für die Einstellungen:
  // off | running | auth (Anmeldung abgelaufen) | nokey (Sync-Passwort fehlt) | error | pending | ok.
  // „ok“ (vollständig synchronisiert) nur, wenn Reisedaten UND die Dokumente aller Reisen ohne Fehler abgeglichen sind.
  function syncState() {
    const meta = getMeta();
    const when = (iso) => (iso ? new Date(iso).toLocaleString(uiLocale()) : '');
    const last = when(meta.lastSync),
      full = when(meta.docsFullAt);
    if (!meta.enabled)
      return { state: 'off', text: _t('sync.general.syncDeaktiviertDatenLiegenNur') };
    if (meta.docsBusy || docsRunning)
      return {
        state: 'running',
        text: _t('sync.general.synchronisierungLaeuftP', {
          p: full ? _t('sync.general.zuletztVollstaendigFull', { full }) : '',
        }),
      };
    if (meta.authExpired)
      return {
        state: 'auth',
        text: _t('sync.general.anmeldungAbgelaufenJetztSynchronisierenAntippen'),
      };
    if (meta.lastError)
      return {
        state: 'error',
        text: _t('rest2.dict.syncFehlgeschlagen', {
          // gespeicherter Fehlertext nur, wenn er in der jetzigen App-Sprache steht
          fehler:
            (meta.lastErrorLang || 'de') === getLanguage() ? meta.lastError : _t('rest.syncFehler'),
          p: last ? _t('rest2.dict.zuletztErfolgreich', { last }) : '',
        }),
      };
    if (!meta.lastSync)
      return { state: 'pending', text: _t('sync.general.ausstehendNochNichtSynchronisiert') };
    if (meta.docsState === 'nokey')
      return {
        state: 'nokey',
        text: _t('sync.general.syncPasswortFehltReisedatenWerden'),
      };
    const trips = meta.docsTrips || {};
    const bad = Object.values(trips)
      .filter((t) => t.failed)
      .map((t) => t.name);
    const tripsTxt = (n) => _t('sync.general.nReiseP', { n, p: n === 1 ? '' : _t('app.plural.n') }),
      docsTxt = (n) => _t('sync.general.nDokumentP', { n, p: n === 1 ? '' : _t('app.plural.e') });
    if (meta.docsState === 'error')
      return {
        state: 'error',
        text: _t('sync.general.fehlgeschlagenPDokumentENicht', {
          p: meta.docsPending || 0,
          p2: bad.length ? ` (${bad.slice(0, 3).join(', ')})` : '',
          p3: full ? _t('sync.general.zuletztVollstaendigFull', { full }) : '',
        }),
      };
    let changed = false;
    try {
      changed = (meta.syncedHash || {})[activeTripId()] !== hashData(buildPayload().data);
    } catch (e) {
      changed = false;
    }
    const pendingDocs = meta.docsState === 'pending' ? meta.docsPending || 0 : 0;
    if (changed || pendingDocs || meta.docsDirtyAt || !meta.docsState) {
      const what = [
        changed ? _t('sync.general.lokaleAenderungen') : '',
        pendingDocs
          ? _t('sync.general.pendingdocsDokumentE', { pendingDocs })
          : meta.docsDirtyAt || !meta.docsState
            ? _t('sync.general.dokumente')
            : '',
      ]
        .filter(Boolean)
        .join(_t('app.misc.und'));
      return {
        state: 'pending',
        text: _t('sync.general.ausstehendWhatNochNichtUebertragen', {
          what,
          p: full
            ? _t('sync.general.zuletztVollstaendigFull', { full })
            : last
              ? _t('sync.general.zuletztLast', { last })
              : '',
        }),
      };
    }
    return {
      state: 'ok',
      text: _t('sync.general.vollstaendigSynchronisiertTripstxtDocstxtVerschluesselt', {
        tripsTxt: tripsTxt(meta.docsTripCount || 1),
        docsTxt: docsTxt(meta.docsTotal || 0),
        p: full || last,
      }),
    };
  }
  function syncStatusText() {
    return syncState().text;
  }

  let docsTimer = null,
    changeTimer = null,
    autoBusy = false,
    autoStarted = false,
    lastAuto = 0;
  // Automatischer Abgleich: beim Start, beim Zurückkehren in die App, nach Änderungen, wieder online
  // und sonst nur alle 10 min (Akku: weniger Funk-Aufwachen). Läuft nie parallel; ohne Netz oder mit abgelaufener Browser-Anmeldung wird still übersprungen.
  async function autoSync(reason) {
    const m = getMeta();
    if (!m.enabled || autoBusy || navigator.onLine === false) return;
    if (document.visibilityState === 'hidden' && reason !== 'change') return;
    // Browser: Ohne Tippen kann Google kein neues Token geben → erst nach „Jetzt synchronisieren“ weiter
    if (m.authExpired && !getToken() && !window.Capacitor?.isNativePlatform?.()) return;
    // Android: nach wiederholt gescheiterter stiller Anmeldung seltener versuchen
    if (silentFails >= 3 && Date.now() - lastAuto < 10 * 60000) return;
    autoBusy = true;
    lastAuto = Date.now();
    autoPrompt = reason === 'start' || reason === 'resume';
    try {
      await syncNow();
      const n = await importRemoteTrips();
      if (n && typeof window.tripsOpenRender === 'function') window.tripsOpenRender();
      await syncDocs();
    } catch (e) {
      console.warn('Auto-Sync (' + reason + '):', e && e.message);
      // Gesperrt: einmal pro Sitzung dezent anbieten, statt ungefragt den Finger zu verlangen
      if (
        e &&
        e.code === 'locked' &&
        !lockedHintShown &&
        typeof window.showUndoToast === 'function'
      ) {
        lockedHintShown = true;
        window.showUndoToast(
          _t('sync.general.cloudSyncWartetVerschluesselungIst'),
          () => {
            window.TripPlannerSync.syncNow({ interactive: true })
              .then(() => window.TripPlannerSync.syncDocs())
              .then(() => window.updateSyncUI?.())
              .catch((err) =>
                notify(
                  _t('sync.general.syncFehlgeschlagenMessage', { message: err.message }),
                  'err',
                ),
              );
          },
          7000,
          _t('sync.general.entsperren'),
        );
      }
    } finally {
      autoBusy = false;
      autoPrompt = false;
      try {
        window.updateSyncUI?.();
      } catch (e) {
        window.softErr?.(e);
      }
    }
  }
  function startAuto() {
    if (autoStarted) return;
    autoStarted = true;
    setInterval(() => autoSync('interval'), 10 * 60000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') autoSync('resume');
    });
    window.addEventListener('online', () => autoSync('online'));
    try {
      window.Capacitor?.Plugins?.App?.addListener?.('resume', () => autoSync('resume'));
    } catch (e) {
      window.softErr?.(e);
    }
    setTimeout(() => autoSync('start'), 3000);
  }
  // Öffentliche API
  window.TripPlannerSync = {
    init: startAuto,
    // Lokale Änderung: nach kurzer Ruhe automatisch hochladen
    changed: () => {
      setLocalChangedAt(activeTripId(), new Date().toISOString());
      if (getMeta().enabled) {
        clearTimeout(changeTimer);
        changeTimer = setTimeout(() => autoSync('change'), 5000);
      }
    },
    connect: async () => {
      interactiveDepth++;
      try {
        if (!getToken()) await requestToken();
        setMeta({ enabled: true });
        await ensureVaultKey();
        await syncNow({ interactive: true });
        const n = await importRemoteTrips();
        syncDocs().catch(() => {});
        notify(
          n
            ? _t('sync.general.mitGoogleDriveVerbundenN', { n })
            : _t('sync.misc.mitDriveVerbunden'),
          'ok',
        );
        if (n && typeof window.tripsOpenRender === 'function') window.tripsOpenRender();
        setMeta({ authExpired: false });
        startAuto();
      } catch (e) {
        notify(_t('sync.general.verbindungFehlgeschlagenMessage', { message: e.message }), 'err');
      } finally {
        interactiveDepth--;
      }
    },
    disconnect: () => {
      setMeta({ enabled: false });
      localStorage.removeItem(TOKEN_KEY);
      notify(_t('sync.general.syncGetrennt'), 'ok');
    },
    syncNow,
    syncDocs,
    // Dokument hier geändert: kurz sammeln, dann abgleichen
    docsChanged: () => {
      setMeta({ docsDirtyAt: new Date().toISOString() });
      clearTimeout(docsTimer);
      docsTimer = setTimeout(() => syncDocs().catch(() => {}), 4000);
    },
    setupVault,
    enableBiometric,
    hasVaultKey: hasKey,
    docsOnMobile: () => localStorage.getItem(MOBILE_KEY) === '1',
    setDocsOnMobile: (on) => {
      on ? localStorage.setItem(MOBILE_KEY, '1') : localStorage.removeItem(MOBILE_KEY);
      if (on) syncDocs().catch(() => {});
    },
    importRemoteTrips,
    deleteRemote,
    statusText: syncStatusText,
    // Nur für Tests: Pause zwischen Wiederholungen verkürzen
    _setRetryBase: (ms) => {
      retryBaseMs = ms;
    },
    status: syncState,
    isEnabled: () => !!getMeta().enabled,
  };
  // Automatischen Abgleich starten, sobald die Seite steht (nur wenn Sync verbunden ist)
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', () => getMeta().enabled && startAuto());
  else if (getMeta().enabled) startAuto();
})();
