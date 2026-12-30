// ─── REISEDOKUMENTE (offline, nur lokal auf diesem Gerät) ─────────────────
// Fotos/PDFs von Pass, Tickets, Hotelbuchungen, JR-Pass, Versicherung … liegen als
// Blobs in IndexedDB (localStorage wäre mit ~5 MB viel zu klein). Sie sind bewusst
// NICHT Teil des JSON-Backups (EXPORT_KEYS) und werden nirgendwohin übertragen.
// Verschlüsselt mit AES-256-GCM. Der Schlüssel wird ohne Passwort beim ersten Speichern
// erzeugt, ist nicht exportierbar und liegt nur in dieser IndexedDB (Store „keys“).
// Nutzt Helfer aus app.js: esc(), showToast(), showUndoToast(), haptic().
(function () {
  'use strict';
  const DB_NAME = tripDbName('jp26_documents'),
    DB_VERSION = 2,
    STORE = 'docs',
    KEY_STORE = 'keys';
  const MAX_FILE = 15 * 1024 * 1024; // PDFs (und fertig verkleinerte Bilder) max. 15 MB
  const MAX_IMG_IN = 50 * 1024 * 1024; // Bild-Rohdatei vor dem Verkleinern
  const MAX_DIM = 2000,
    THUMB_DIM = 320,
    JPEG_Q = 0.85,
    THUMB_Q = 0.7;
  const KEEP_ORIGINAL_MAX = 2.5 * 1024 * 1024; // kleine JPEG/PNG/WebP ≤ 2000 px bleiben unverändert
  const MAX_DOCS = 200,
    TITLE_MAX = 80;
  // [id, Schlüssel der Bezeichnung (i18n), Phosphor-Icon, Ersatz-Emoji]
  const CATS = [
    ['passport', 'documents.cats.passport', 'identification-card', '🛂'],
    ['transport', 'documents.cats.transport', 'airplane-tilt', '✈️'],
    ['hotel', 'documents.cats.hotel', 'bed', '🏨'],
    ['insurance', 'documents.cats.insurance', 'first-aid-kit', '🩺'],
    ['other', 'documents.cats.other', 'file', '📄'],
  ];
  // Früher „Tickets & Flüge“ (ticket) und „JR-Pass & Bahn“ (jrpass): jetzt eine Kategorie „Transport“.
  // Gespeicherte Werte bleiben gültig und werden nur beim Anzeigen zusammengeführt.
  const LEGACY_CATS = { ticket: 'transport', jrpass: 'transport' };
  const canonCat = (id) => LEGACY_CATS[id] || id;
  const CAT_IDS = new Set([...CATS.map((c) => c[0]), ...Object.keys(LEGACY_CATS)]);
  const catOf = (id) => CATS.find((c) => c[0] === canonCat(id)) || CATS[CATS.length - 1];
  const icon = (name, fb) => `<i class="ph ph-${name}" data-fb="${fb}" aria-hidden="true"></i>`;

  let docs = []; // normalisierte Datensätze inkl. Blob-Referenzen
  let state = 'idle'; // idle | loading | ready | error
  let loadError = null;
  let listUrls = []; // Object-URLs der Vorschaubilder (beim Neu-Rendern freigeben)
  let viewerUrl = null;
  let pending = null; // { file, kind } – im Hinzufügen-Dialog gewählte Datei
  let pendingUrl = null;
  let editId = null; // gesetzt = Dialog im Umbenennen-Modus
  let persistAsked = false;
  let unreadableCount = 0; // Dokumente, die sich nicht entschlüsseln ließen (fehlen sonst still im Backup)

  // ─── IndexedDB ──────────────────────────────────────────────────────────
  // Verständliche Fehlermeldungen für Quota, fehlendes IndexedDB, privaten Modus.
  function dbError(e) {
    const name = (e && e.name) || '';
    const err = new Error();
    if (name === 'QuotaExceededError' || /quota/i.test((e && e.message) || '')) {
      err.code = 'quota';
      err.message = _t('documents.reisedokumente.speicherVollBittePlatzSchaffen');
    } else if (
      name === 'unsupported' ||
      name === 'SecurityError' ||
      name === 'InvalidStateError' ||
      name === 'TimeoutError' ||
      name === 'UnknownError'
    ) {
      err.code = 'unavailable';
      err.message = _t('documents.reisedokumente.lokalerDokumentenSpeicherNichtVerfuegbar');
    } else {
      err.code = 'other';
      err.message = _t('documents.reisedokumente.speichernFehlgeschlagenP', {
        p: name ? ` (${name})` : '',
      });
    }
    return err;
  }
  let dbP = null;
  function openDb() {
    if (dbP) return dbP;
    dbP = new Promise((resolve, reject) => {
      let req;
      try {
        if (!window.indexedDB) throw { name: 'unsupported' };
        req = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (e) {
        reject(dbError(e));
        return;
      }
      const timer = setTimeout(() => reject(dbError({ name: 'TimeoutError' })), 8000);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(KEY_STORE))
          db.createObjectStore(KEY_STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => {
        clearTimeout(timer);
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbP = null;
        };
        db.onclose = () => {
          dbP = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        clearTimeout(timer);
        reject(dbError(req.error));
      };
    });
    dbP.catch(() => {
      dbP = null;
    }); // nächster Versuch darf neu öffnen
    return dbP;
  }
  async function withStore(mode, fn, store = STORE) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      let tx, req;
      try {
        tx = db.transaction(store, mode);
        req = fn(tx.objectStore(store));
      } catch (e) {
        dbP = null;
        reject(dbError(e));
        return;
      }
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onabort = tx.onerror = () => reject(dbError(tx.error || (req && req.error)));
    });
  }
  const dbGetAll = () => withStore('readonly', (st) => st.getAll());
  const dbPut = (rec) => withStore('readwrite', (st) => st.put(rec));
  const dbDelete = (id) => withStore('readwrite', (st) => st.delete(id));

  // ─── Verschlüsselung ohne Passwort ──────────────────────────────────────
  // AES-256-GCM. Der Schlüssel entsteht beim ersten Speichern und bleibt als CryptoKey
  // (nicht exportierbar) im Browser. Der Nutzer muss nichts festlegen.
  let keyP = null;
  function getKey() {
    if (keyP) return keyP;
    if (!(window.crypto && crypto.subtle)) return Promise.reject(dbError({ name: 'unsupported' }));
    keyP = (async () => {
      const existing = await withStore('readonly', (st) => st.get('doc-key'), KEY_STORE);
      if (existing && existing.key) return existing.key;
      const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
        'encrypt',
        'decrypt',
      ]);
      await withStore('readwrite', (st) => st.put({ id: 'doc-key', key }), KEY_STORE);
      return key;
    })();
    keyP.catch(() => {
      keyP = null;
    });
    return keyP;
  }
  // Jeder Inhalt bekommt einen eigenen zufälligen IV (12 Byte) – nie zweimal derselbe.
  async function encK(key, bytes) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return { iv, ct: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes) };
  }
  const decK = (key, box) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.iv }, key, box.ct);
  // Datensatz für IndexedDB: Titel, Bild und Vorschau sind verschlüsselt.
  // Im Klartext bleiben nur Kategorie, Typ und Datum für Sortierung und Anzeige.
  async function sealRecordK(key, d) {
    const title = await encK(key, new TextEncoder().encode(JSON.stringify({ title: d.title })));
    const blob = await encK(key, await d.blob.arrayBuffer());
    const thumb = d.thumb
      ? Object.assign(await encK(key, await d.thumb.arrayBuffer()), { type: d.thumb.type })
      : null;
    return {
      id: d.id,
      cat: d.cat,
      kind: d.kind,
      created: d.created,
      ref: d.ref || '',
      v: 2,
      title,
      blob: Object.assign(blob, { type: d.blob.type }),
      thumb,
    };
  }
  async function openRecordK(key, row) {
    const { title } = JSON.parse(new TextDecoder().decode(await decK(key, row.title)));
    const blob = new Blob([await decK(key, row.blob)], { type: row.blob.type || '' });
    const thumb = row.thumb
      ? new Blob([await decK(key, row.thumb)], { type: row.thumb.type || '' })
      : null;
    return {
      id: row.id,
      title,
      cat: row.cat,
      kind: row.kind,
      created: row.created,
      ref: row.ref,
      blob,
      thumb,
    };
  }
  const sealRecord = async (d) => sealRecordK(await getKey(), d);
  const openRecord = async (row) => openRecordK(await getKey(), row);

  // ─── Dokumente anderer Reisen (eigene Datenbank, eigener Schlüssel) ─────
  // Für das vollständige Backup aller Reisen und dessen Wiederherstellung. Eine noch nicht
  // vorhandene Datenbank wird beim Lesen nicht angelegt.
  function openOtherDb(name, create) {
    return new Promise((resolve, reject) => {
      let req,
        missing = false;
      try {
        req = indexedDB.open(name, DB_VERSION);
      } catch (e) {
        reject(dbError(e));
        return;
      }
      req.onupgradeneeded = (e) => {
        if (!create && e.oldVersion === 0) {
          missing = true;
          req.transaction.abort();
          return;
        }
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(KEY_STORE))
          db.createObjectStore(KEY_STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => (missing ? resolve(null) : reject(dbError(req.error)));
    });
  }
  function otherTx(db, store, mode, fn) {
    return new Promise((resolve, reject) => {
      let tx, req;
      try {
        tx = db.transaction(store, mode);
        req = fn(tx.objectStore(store));
      } catch (e) {
        reject(dbError(e));
        return;
      }
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onabort = tx.onerror = () => reject(dbError(tx.error || (req && req.error)));
    });
  }
  async function otherKey(db, create) {
    const existing = await otherTx(db, KEY_STORE, 'readonly', (st) => st.get('doc-key'));
    if (existing && existing.key) return existing.key;
    if (!create) return null;
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]);
    await otherTx(db, KEY_STORE, 'readwrite', (st) => st.put({ id: 'doc-key', key }));
    return key;
  }
  // Liefert { docs, unreadable } – unreadable zählt Dokumente, die sich nicht entschlüsseln ließen.
  async function readTripDocs(name) {
    if (name === DB_NAME) {
      await ensureLoaded();
      return { docs: docs.slice(), unreadable: unreadableCount };
    }
    const db = await openOtherDb(name, false);
    if (!db) return { docs: [], unreadable: 0 };
    try {
      const rows = await otherTx(db, STORE, 'readonly', (st) => st.getAll());
      const key = await otherKey(db, false);
      const out = [];
      let unreadable = 0;
      for (const row of Array.isArray(rows) ? rows : []) {
        try {
          const d =
            row && row.v === 2 ? (key ? normDoc(await openRecordK(key, row)) : null) : normDoc(row);
          if (d) out.push(d);
          else unreadable++;
        } catch (e) {
          unreadable++;
        }
      }
      return { docs: out, unreadable };
    } finally {
      db.close();
    }
  }
  async function writeTripDoc(name, raw) {
    if (name === DB_NAME) return syncApi.put(raw);
    const d = normDoc(raw);
    if (!d) throw new Error(_t('documents.reisedokumente.ungueltigesDokument'));
    const db = await openOtherDb(name, true);
    try {
      const rec = await sealRecordK(await otherKey(db, true), d);
      await otherTx(db, STORE, 'readwrite', (st) => st.put(rec));
    } finally {
      db.close();
    }
    return metaHash(d);
  }

  async function removeTripDoc(name, id) {
    if (name === DB_NAME) return syncApi.remove(id);
    const db = await openOtherDb(name, false);
    if (!db) return;
    try {
      await otherTx(db, STORE, 'readwrite', (st) => st.delete(id));
    } finally {
      db.close();
    }
  }
  // Zugriff auf die Dokumente einer beliebigen Reise für den Drive-Abgleich (gleiche Methoden wie syncApi).
  // Die aktive Reise nutzt den geladenen Bestand, andere Reisen werden einmal gelesen.
  // unreadable > 0: Dokumente, die sich hier nicht entschlüsseln lassen – dann löscht der Abgleich nichts in Drive.
  async function tripStore(name) {
    if (name === DB_NAME) {
      await ensureLoaded();
      return {
        list: syncApi.list,
        get: syncApi.get,
        put: syncApi.put,
        remove: syncApi.remove,
        unreadable: unreadableCount,
        live: true,
      };
    }
    const r = await readTripDocs(name);
    const map = new Map(r.docs.map((d) => [d.id, d]));
    return {
      list: async () => [...map.values()].map((d) => ({ id: d.id, h: metaHash(d) })),
      get: async (id) => map.get(id) || null,
      put: async (raw) => {
        const h = await writeTripDoc(name, raw);
        const d = normDoc(raw);
        if (d) map.set(d.id, d);
        return h;
      },
      remove: async (id) => {
        await removeTripDoc(name, id);
        map.delete(id);
      },
      unreadable: r.unreadable,
      live: false,
    };
  }

  // ─── Normalisieren (Datenbank-Inhalte nie ungeprüft anzeigen) ───────────
  const REF_RE = /^(?:(?:hotel|leg):-?\d{1,20}(?:\.\d+)?|arrival|return)$/;
  const cleanTitle = (t) =>
    (typeof t === 'string' ? t : '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, TITLE_MAX);
  function normDoc(d) {
    if (
      !d ||
      typeof d !== 'object' ||
      typeof d.id !== 'string' ||
      !d.id ||
      !(d.blob instanceof Blob)
    )
      return null;
    return {
      id: d.id.slice(0, 60),
      title: cleanTitle(d.title) || _t('rest.dokument'),
      cat: CAT_IDS.has(d.cat) ? d.cat : 'other',
      kind: d.kind === 'pdf' ? 'pdf' : d.kind === 'mail' ? 'mail' : 'image',
      created: Number.isFinite(d.created) ? d.created : 0,
      // Verknüpfung mit Unterkunft (hotel:<Stations-ID>), Etappe (leg:<ID der Zielstation>), Anreise oder Rückreise
      ref: typeof d.ref === 'string' && REF_RE.test(d.ref) ? d.ref : '',
      blob: d.blob,
      thumb: d.thumb instanceof Blob ? d.thumb : null,
    };
  }

  // Anhänge an Stationen/Etappen: Stationsliste und Tagesplan neu zeichnen, wenn sich Verknüpfungen ändern.
  function refsChanged() {
    try {
      window.renderPlaces?.();
      window.renderDayPlan?.();
    } catch (e) {
      console.warn('Dokumente:', e);
    }
  }
  function byRef(ref) {
    if (state === 'idle') load();
    return docs
      .filter((d) => d.ref === ref)
      .sort((a, b) => a.created - b.created)
      .map((d) => ({ id: d.id, title: d.title, kind: d.kind }));
  }
  let presetRef = '';
  let loadP = null;
  function load() {
    return (
      loadP ||
      (loadP = loadNow().finally(() => {
        loadP = null;
      }))
    );
  }
  async function loadNow() {
    state = 'loading';
    try {
      const rows = await dbGetAll();
      const loaded = [],
        legacy = [];
      let bad = 0;
      for (const row of Array.isArray(rows) ? rows : []) {
        try {
          if (row && row.v === 2) loaded.push(normDoc(await openRecord(row)));
          else if (row && row.blob instanceof Blob) {
            const d = normDoc(row);
            if (d) {
              loaded.push(d);
              legacy.push(d);
            }
          } else bad++;
        } catch (e) {
          bad++;
          console.warn(
            _t('documents.reisedokumente.dokumentNichtLesbar'),
            (e && e.name) || _t('documents.reisedokumente.fehler'),
          );
        }
      }
      unreadableCount = bad + loaded.filter((x) => !x).length;
      docs = loaded.filter(Boolean);
      // Altbestand (unverschlüsselt, vor dieser Version) nachträglich verschlüsseln
      for (const d of legacy) {
        try {
          await dbPut(await sealRecord(d));
        } catch (e) {
          console.warn('Verschlüsselung fehlgeschlagen', d.id, e);
        }
      }
      state = 'ready';
      loadError = null;
      if (docs.some((d) => d.ref)) refsChanged();
    } catch (e) {
      state = 'error';
      loadError = e;
      console.warn('Dokumente: IndexedDB nicht nutzbar', e);
    }
    render();
  }

  // ─── Bildverarbeitung ───────────────────────────────────────────────────
  async function decodeImage(file) {
    if (typeof createImageBitmap === 'function') {
      try {
        return await createImageBitmap(file, { imageOrientation: 'from-image' });
      } catch (e) {
        window.softErr?.(e);
      }
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file),
        img = new Image();
      img.onload = () => {
        resolve(img);
        setTimeout(() => URL.revokeObjectURL(url), 0);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('decode'));
      };
      img.src = url;
    });
  }
  function encodeScaled(src, max, quality) {
    const sw = src.naturalWidth || src.width,
      sh = src.naturalHeight || src.height;
    const s = Math.min(1, max / Math.max(sw, sh, 1));
    const w = Math.max(1, Math.round(sw * s)),
      h = Math.max(1, Math.round(sh * s));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h); // transparente PNGs nicht schwarz werden lassen
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, w, h);
    return new Promise((resolve, reject) =>
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', quality),
    );
  }
  async function processImage(file) {
    if (file.size > MAX_IMG_IN) throw new Error(_t('documents.reisedokumente.bildIstZuGrossMax'));
    let bmp;
    try {
      bmp = await decodeImage(file);
    } catch (e) {
      throw new Error(_t('documents.reisedokumente.bildformatWirdVonDiesemBrowser'));
    }
    try {
      const sw = bmp.naturalWidth || bmp.width,
        sh = bmp.naturalHeight || bmp.height;
      const keep =
        /^image\/(jpeg|png|webp)$/.test(file.type) &&
        Math.max(sw, sh) <= MAX_DIM &&
        file.size <= KEEP_ORIGINAL_MAX;
      const blob = keep
        ? file.slice(0, file.size, file.type)
        : await encodeScaled(bmp, MAX_DIM, JPEG_Q);
      const thumb = await encodeScaled(bmp, THUMB_DIM, THUMB_Q).catch(() => null);
      if (blob.size > MAX_FILE)
        throw new Error(_t('documents.reisedokumente.bildIstAuchVerkleinertNoch'));
      return { blob, thumb };
    } finally {
      try {
        bmp.close?.();
      } catch (e) {
        window.softErr?.(e);
      }
    }
  }
  async function readHead(blob, n) {
    const part = blob.slice(0, n);
    if (part.arrayBuffer) return new Uint8Array(await part.arrayBuffer());
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(new Uint8Array(fr.result));
      fr.onerror = () => reject(fr.error);
      fr.readAsArrayBuffer(part);
    });
  }
  async function processPdf(file) {
    if (file.size > MAX_FILE) throw new Error(_t('documents.reisedokumente.pdfIstZuGrossMax'));
    const head = await readHead(file, 5);
    // Magic Bytes "%PDF-" – verhindert, dass z. B. eine umbenannte HTML-Datei gespeichert wird
    if (String.fromCharCode(...head) !== '%PDF-')
      throw new Error(_t('documents.reisedokumente.dateiIstKeinGueltigesPdf'));
    return { blob: file.slice(0, file.size, 'application/pdf'), thumb: null };
  }
  // Buchungsmails: .eml, gespeicherte HTML-Seite oder Text. Gespeichert als reiner Text-Blob (nie als HTML angezeigt).
  const MAX_MAIL = 5 * 1024 * 1024;
  async function processMail(file) {
    if (file.size > MAX_MAIL) throw new Error(_t('documents.reisedokumente.mailIstZuGrossMax'));
    return { blob: file.slice(0, file.size, 'text/plain'), thumb: null };
  }
  function kindOf(file) {
    if (!file) return null;
    if (
      /^(message\/rfc822|text\/html|text\/plain)$/.test(file.type) ||
      /\.(eml|html?|txt|mht)$/i.test(file.name || '')
    )
      return 'mail';
    if (file.type === 'application/pdf' || (!file.type && /\.pdf$/i.test(file.name || '')))
      return 'pdf';
    if (/^image\//.test(file.type) && file.type !== 'image/svg+xml') return 'image';
    if (!file.type && /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(file.name || '')) return 'image';
    return null;
  }

  // ─── Speicherplatz ──────────────────────────────────────────────────────
  function askPersist() {
    if (persistAsked) return;
    persistAsked = true;
    try {
      navigator.storage
        ?.persisted?.()
        .then((p) => (p ? true : navigator.storage.persist?.()))
        .then(() => updateStorageInfo())
        .catch(() => {});
    } catch (e) {
      window.softErr?.(e);
    }
  }
  const fmtSize = (b) =>
    b >= 1024 ** 3
      ? Math.round(b / 1024 ** 3) + ' GB'
      : b >= 1024 * 1024
        ? fmtDec(b / 1024 / 1024) + ' MB'
        : Math.max(1, Math.round(b / 1024)) + ' KB';
  async function updateStorageInfo() {
    const el = document.getElementById('docStorageInfo');
    if (!el) return;
    const parts = [];
    const total = docs.reduce((s, d) => s + d.blob.size + (d.thumb ? d.thumb.size : 0), 0);
    if (docs.length)
      parts.push(
        _t('documents.misc.nDokumenteSize', {
          n: docs.length,
          p: docs.length === 1 ? '' : _t('app.plural.e'),
          size: fmtSize(total),
        }),
      );
    try {
      const p = await navigator.storage?.persisted?.();
      if (p === true) parts.push(_t('rest2.modA.dauerhaft'));
      else if (p === false && docs.length)
        parts.push(_t('documents.reisedokumente.browserDarfBeiSpeichermangelLoeschen'));
    } catch (e) {
      window.softErr?.(e);
    }
    try {
      const est = await navigator.storage?.estimate?.();
      if (est && est.quota)
        parts.push(
          _t('documents.misc.freiCa', { size: fmtSize(Math.max(0, est.quota - (est.usage || 0))) }),
        );
    } catch (e) {
      window.softErr?.(e);
    }
    el.textContent = parts.join(' · ');
  }

  // Vorschläge für die leere Seite; Führerschein nur mit Mietwagen
  function suggestions() {
    const car = [arrivalTransport, ...places.slice(1).map((p) => p.transport)].some((x) =>
      /mietwagen/i.test(String(x || '')),
    );
    return [
      ['identification-card', '🛂', 'passport', _t('documents.vorschlag.reisepass'), true],
      ['airplane-tilt', '✈️', 'transport', _t('documents.vorschlag.tickets')],
      ['bed', '🏨', 'hotel', _t('documents.vorschlag.hotel')],
      ...(car ? [['car', '🚗', 'passport', _t('documents.vorschlag.fuehrerschein'), true]] : []),
      ['first-aid-kit', '🩺', 'insurance', _t('documents.vorschlag.versicherung'), true],
    ];
  }

  // ─── Rendern ────────────────────────────────────────────────────────────
  function render() {
    const list = document.getElementById('documentsList');
    if (!list) return;
    if (state === 'idle') {
      load();
    }
    listUrls.forEach((u) => URL.revokeObjectURL(u));
    listUrls = [];
    const note = `<details class="doc-note"><summary>${icon('lock-simple', '🔒')}<span>${_t('documents.reisedokumente.verschluesseltKurz')}</span>${icon('caret-down', '▾')}</summary><p>${_t('documents.reisedokumente.offlineVerfuegbarMitSyncPasswort')}<span class="doc-storage" id="docStorageInfo"></span></p></details>`;
    const fab = document.getElementById('docFab');
    if (fab) fab.hidden = state === 'error';
    if (state === 'idle' || state === 'loading') {
      list.innerHTML =
        note + `<div class="empty-acts">${_t('documents.reisedokumente.ladeDokumente')}</div>`;
      return;
    }
    if (state === 'error') {
      list.innerHTML =
        note +
        `<div class="empty-acts">⚠️ ${esc(loadError && loadError.message)}<br><button type="button" class="btn empty-cta" data-doc-retry>${_t('documents.reisedokumente.erneutVersuchen')}</button></div>`;
      return;
    }
    if (!docs.length) {
      list.innerHTML =
        note +
        `<div class="sugg-empty"><h2>${_t('documents.vorschlag.titel')}</h2><p>${_t('documents.vorschlag.hinweis')}</p><div class="sugg-list">${suggestions()
          .map(
            // Sammelbegriffe (Tickets, Hotelbuchungen) taugen nicht als Titel eines einzelnen Dokuments
            ([ic, fb, cat, label, asTitle]) =>
              `<button type="button" class="sugg-row" data-doc-add data-cat="${cat}" data-title="${asTitle ? esc(label) : ''}">${icon(ic, fb)}<span><b>${esc(label)}</b></span>${icon('plus', '+')}</button>`,
          )
          .join('')}</div></div>`;
      updateStorageInfo();
      return;
    }
    const groups = CATS.map((c) => ({
      c,
      items: docs.filter((d) => canonCat(d.cat) === c[0]).sort((a, b) => b.created - a.created),
    })).filter((g) => g.items.length);
    list.innerHTML =
      note +
      groups
        .map(
          ({ c, items }) => `
        <h3 class="doc-sect" aria-level="2">${esc(_t(c[1]))} <span>${items.length}</span></h3>
        <div class="doc-group">
            ${items
              .map((d) => {
                let thumb;
                if (d.thumb || d.kind === 'image') {
                  const u = URL.createObjectURL(d.thumb || d.blob);
                  listUrls.push(u);
                  thumb = `<img class="doc-thumb" src="${esc(u)}" alt="" loading="lazy" decoding="async">`;
                } else
                  thumb =
                    d.kind === 'mail'
                      ? `<span class="doc-thumb doc-thumb-pdf">${icon('envelope-simple', '✉️')}<span>${_t('documents.reisedokumente.mail')}</span></span>`
                      : `<span class="doc-thumb doc-thumb-pdf">${icon('file-pdf', '📄')}<span>PDF</span></span>`;
                return `
            <div class="doc-item">
                <button type="button" class="doc-open" data-doc-open="${esc(d.id)}" aria-label="${_t('documents.reisedokumente.titleOeffnen', { title: esc(d.title) })}">
                    ${thumb}
                    <span class="doc-text"><span class="doc-title">${esc(d.title)}</span><span class="doc-meta">${d.kind === 'pdf' ? 'PDF' : d.kind === 'mail' ? _t('documents.reisedokumente.mail') : _t('documents.reisedokumente.bild')} · ${esc(fmtSize(d.blob.size))}${d.created ? ' · ' + esc(new Date(d.created).toLocaleDateString(uiLocale())) : ''}</span></span>
                </button>
                <button type="button" class="doc-act" data-doc-edit="${esc(d.id)}" aria-label="${esc(_t('app.extra.tUmbenennen', { t: d.title }))}">${icon('pencil-simple', '✏️')}</button>
                <button type="button" class="doc-act" data-doc-del="${esc(d.id)}" aria-label="${_t('documents.reisedokumente.titleLoeschen', { title: esc(d.title) })}">${icon('trash', '✕')}</button>
            </div>`;
              })
              .join('')}
        </div>`,
        )
        .join('');
    updateStorageInfo();
  }

  // ─── Öffnen ─────────────────────────────────────────────────────────────
  function openDoc(id) {
    const d = docs.find((x) => x.id === id);
    if (!d) return;
    haptic();
    const dlg = document.getElementById('modal-doc-viewer');
    const img = document.getElementById('docViewerImg');
    const pdfBox = document.getElementById('docViewerPdf');
    document.getElementById('docViewerTitle').textContent = d.title;
    pdfBox.replaceChildren();
    if (d.kind === 'mail') {
      // Mail als lesbarer Text (textContent – HTML der Mail wird nie ausgeführt oder gerendert)
      img.hidden = true;
      pdfBox.hidden = false;
      const pre = document.createElement('pre');
      pre.className = 'doc-viewer-text';
      pre.textContent = _t('documents.reisedokumente.wirdGeladen');
      pdfBox.appendChild(pre);
      dlg.showModal();
      (window.bookingRead?.mailRead
        ? window.bookingRead.mailRead(d.blob)
        : d.blob.text().then((text) => ({ text }))
      )
        .then((r) => {
          pre.textContent = r.text || _t('documents.reisedokumente.leer');
        })
        .catch(() => {
          pre.textContent = _t('documents.reisedokumente.mailKonnteNichtGelesenWerden');
        });
      return;
    }
    if (d.kind === 'pdf') {
      // PDF in der App anzeigen (Seiten als Bilder über pdf.js). Ein neuer Tab funktioniert
      // in der Android-App nicht; er bleibt nur als Ausweg, wenn pdf.js nicht geladen werden kann.
      img.hidden = true;
      pdfBox.hidden = false;
      pdfBox.innerHTML = `<p class="doc-viewer-msg">${_t('documents.reisedokumente.pdfWirdGeladen')}</p>`;
      dlg.showModal();
      const run = ++pdfRun;
      renderPdf(d, pdfBox, run).catch((e) => {
        console.warn('PDF anzeigen:', e);
        if (run !== pdfRun) return;
        pdfBox.innerHTML = `<p class="doc-viewer-msg">${_t('documents.reisedokumente.dasPdfKonnteHierNicht')}<br><button type="button" class="btn" id="docPdfExternal">${_t('documents.reisedokumente.imBrowserOeffnen')}</button></p>`;
        pdfBox.querySelector('#docPdfExternal').onclick = () => openPdfExternal(d);
      });
      return;
    }
    img.hidden = false;
    pdfBox.hidden = true;
    if (viewerUrl) URL.revokeObjectURL(viewerUrl);
    viewerUrl = URL.createObjectURL(d.blob);
    img.classList.remove('zoomed');
    img.src = viewerUrl;
    img.alt = d.title;
    dlg.showModal();
  }
  let pdfRun = 0; // verwirft Seiten eines PDFs, wenn inzwischen ein anderes Dokument geöffnet wurde
  const PDF_MAX_PAGES = 30;
  async function renderPdf(d, box, run) {
    if (!window.bookingRead?.loadPdfJs) throw new Error('pdf.js fehlt');
    const lib = await window.bookingRead.loadPdfJs();
    const pdf = await lib.getDocument(
      window.bookingRead.pdfSource(new Uint8Array(await d.blob.arrayBuffer())),
    ).promise;
    if (run !== pdfRun) return;
    box.replaceChildren();
    const width = Math.min(box.clientWidth || window.innerWidth, 1000);
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    for (let p = 1; p <= Math.min(pdf.numPages, PDF_MAX_PAGES); p++) {
      const page = await pdf.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (width / vp.width) * dpr });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.setAttribute('role', 'img');
      canvas.setAttribute(
        'aria-label',
        _t('documents.reisedokumente.titleSeitePVonNumpages', {
          title: d.title,
          p,
          numPages: pdf.numPages,
        }),
      );
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      if (run !== pdfRun) return;
      box.appendChild(canvas);
    }
    if (pdf.numPages > PDF_MAX_PAGES) {
      const more = document.createElement('p');
      more.className = 'doc-viewer-msg';
      more.textContent = _t('documents.reisedokumente.esWerdenDieErstenPdf', {
        PDF_MAX_PAGES,
        numPages: pdf.numPages,
      });
      box.appendChild(more);
    }
  }
  function openPdfExternal(d) {
    // Typ immer fest auf application/pdf setzen: eine blob:-URL läuft im App-Origin,
    // ein falscher MIME-Typ (z. B. text/html) dürfte dort niemals gerendert werden.
    const url = URL.createObjectURL(new Blob([d.blob], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
  }

  // ─── Hinzufügen / Umbenennen ────────────────────────────────────────────
  function setPending(file) {
    const box = document.getElementById('docPicked');
    if (pendingUrl) {
      URL.revokeObjectURL(pendingUrl);
      pendingUrl = null;
    }
    pending = null;
    if (!file) {
      box.hidden = true;
      box.replaceChildren();
      return;
    }
    const kind = kindOf(file);
    if (!kind) {
      showToast(_t('documents.reisedokumente.nurBilderPdfsOderMails'));
      box.hidden = true;
      return;
    }
    if (kind === 'pdf' && file.size > MAX_FILE) {
      showToast(_t('documents.reisedokumente.pdfIstZuGrossMax2'));
      box.hidden = true;
      return;
    }
    pending = { file, kind };
    let prev;
    if (kind === 'image') {
      pendingUrl = URL.createObjectURL(file);
      prev = `<img class="doc-thumb" src="${esc(pendingUrl)}" alt="">`;
    } else
      prev =
        kind === 'mail'
          ? `<span class="doc-thumb doc-thumb-pdf">${icon('envelope-simple', '✉️')}<span>${_t('documents.reisedokumente.mail')}</span></span>`
          : `<span class="doc-thumb doc-thumb-pdf">${icon('file-pdf', '📄')}<span>PDF</span></span>`;
    box.innerHTML = `${prev}<span class="doc-text"><span class="doc-title">${esc(file.name || _t('journalplus.tagebuchFotosOrt.foto'))}</span><span class="doc-meta">${esc(fmtSize(file.size))}</span></span>`;
    box.hidden = false;
    const t = document.getElementById('doc-title');
    if (!t.value.trim())
      t.value = cleanTitle((file.name || '').replace(/\.[a-z0-9]{2,5}$/i, '')).slice(0, TITLE_MAX);
  }
  // preset (optional): { ref, cat, title } – Anhang für eine Unterkunft oder Etappe.
  // Geteilt aus einer anderen App (Android: ShareIntent-Plugin, Web: Share Target): Dokument-Dialog vorbefüllt öffnen
  function openShared(d) {
    if (!d || (!d.text && !d.data && !d.file && !d.error)) return;
    if (d.error) {
      showToast(
        d.error === 'too-large'
          ? _t('documents.reisedokumente.geteilteDateiIstZuGross')
          : _t('documents.reisedokumente.geteilteDateiKonnteNichtGelesen'),
        5000,
      );
      return;
    }
    const title =
      cleanTitle(d.title || String(d.name || '').replace(/\.[a-z0-9]{2,5}$/i, '')) ||
      _t('documents.reisedokumente.buchung');
    if (typeof window.switchView === 'function') {
      try {
        window.switchView('view-documents');
      } catch (e) {
        window.softErr?.(e);
      }
    }
    if (d.file) {
      openAdd({ title, cat: 'other' });
      setPending(d.file);
      if (d.count > 1)
        showToast(_t('documents.reisedokumente.nurErsteDatei', { n: d.count }), 5000);
      return;
    }
    if (d.data) {
      let file;
      try {
        const bin = atob(d.data);
        file = new File(
          [Uint8Array.from(bin, (c) => c.charCodeAt(0))],
          d.name || _t('rest2.modA.geteilt'),
          {
            type: d.mime || '',
          },
        );
      } catch (e) {
        showToast(_t('documents.reisedokumente.geteilteDateiKonnteNichtGelesen'));
        return;
      }
      openAdd({ title, cat: 'other' });
      setPending(file);
      return;
    }
    openAdd({ text: d.text, title, cat: 'other' });
  }
  // Web Share Target: Der Service Worker hält die geteilte Datei im Arbeitsspeicher und gibt sie einmal heraus
  async function takeShared() {
    let item = null;
    try {
      const sw = (await navigator.serviceWorker.ready).active;
      item = await new Promise((resolve) => {
        const ch = new MessageChannel();
        const timer = setTimeout(() => resolve(null), 5000);
        ch.port1.onmessage = (ev) => {
          clearTimeout(timer);
          resolve(ev.data);
        };
        sw.postMessage({ type: 'share-take' }, [ch.port2]);
      });
    } catch (e) {
      window.softErr?.(e, 'Teilen');
    }
    await whenLoaded();
    if (!item) return openShared({ error: 'unreadable' });
    const text = [item.text, item.url].filter(Boolean).join('\n').trim();
    openShared(
      item.file
        ? { file: item.file, name: item.file.name, title: item.title, count: item.count }
        : { text, title: item.title },
    );
  }
  function initNativeShare() {
    const C = window.Capacitor;
    if (!C?.isNativePlatform?.()) return;
    let P = null;
    try {
      P = C.registerPlugin ? C.registerPlugin('ShareIntent') : C.Plugins?.ShareIntent;
    } catch (e) {
      P = C.Plugins?.ShareIntent || null;
    }
    if (!P?.take) return;
    const pull = () =>
      P.take()
        .then((d) => whenLoaded().then(() => openShared(d)))
        .catch((e) => console.warn('Teilen:', e));
    try {
      P.addListener?.('share', pull);
    } catch (e) {
      window.softErr?.(e);
    }
    pull();
  }
  function openAdd(preset) {
    if (state === 'idle') load();
    if (state === 'error') {
      showToast(
        '⚠️ ' +
          (loadError ? loadError.message : _t('documents.reisedokumente.speicherNichtVerfuegbar')),
      );
      return;
    }
    if (docs.length >= MAX_DOCS) {
      showToast(_t('documents.reisedokumente.maximalMaxDocsDokumente', { MAX_DOCS }));
      return;
    }
    editId = null;
    const dlg = document.getElementById('modal-doc');
    document.getElementById('modal-doc-title').textContent = _t(
      'documents.reisedokumente.dokumentHinzufuegen',
    );
    document.getElementById('docPick').hidden = false;
    document.getElementById('docSizeHint').hidden = false;
    document.getElementById('docFileInput').value = '';
    document.getElementById('docFileCamera').value = '';
    const pre =
      preset &&
      typeof preset === 'object' &&
      typeof preset.ref === 'string' &&
      REF_RE.test(preset.ref)
        ? preset
        : null;
    document.getElementById('modal-doc-title').textContent = pre
      ? _t('documents.reisedokumente.bestaetigungAnhaengen')
      : _t('documents.reisedokumente.dokumentHinzufuegen');
    document.getElementById('doc-title').value = pre
      ? cleanTitle(pre.title)
      : typeof preset?.title === 'string'
        ? cleanTitle(preset.title)
        : '';
    document.getElementById('doc-cat').value =
      pre && CAT_IDS.has(pre.cat)
        ? canonCat(pre.cat)
        : CAT_IDS.has(preset?.cat)
          ? canonCat(preset.cat)
          : 'passport';
    setPending(null);
    document.getElementById('docPasteBox').hidden = true;
    document.getElementById('docPasteText').value =
      typeof preset?.text === 'string' ? preset.text.slice(0, 60000) : '';
    if (preset?.text) document.getElementById('docPasteBox').hidden = false;
    presetRef = pre ? pre.ref : '';
    dlg.showModal();
  }
  function openEdit(id) {
    const d = docs.find((x) => x.id === id);
    if (!d) return;
    editId = id;
    setPending(null);
    document.getElementById('modal-doc-title').textContent = _t(
      'documents.reisedokumente.dokumentUmbenennen',
    );
    document.getElementById('docPick').hidden = true;
    document.getElementById('docPasteBox').hidden = true;
    document.getElementById('docSizeHint').hidden = true;
    document.getElementById('doc-title').value = d.title;
    document.getElementById('doc-cat').value = canonCat(d.cat);
    document.getElementById('modal-doc').showModal();
  }
  let saving = false;
  async function save() {
    if (saving) return;
    const title = cleanTitle(document.getElementById('doc-title').value);
    const cat = CAT_IDS.has(document.getElementById('doc-cat').value)
      ? document.getElementById('doc-cat').value
      : 'other';
    if (!title) {
      showToast(_t('documents.reisedokumente.bitteEinenTitelEingeben'));
      return;
    }
    const btn = document.getElementById('docSaveBtn');
    let changedRef = false,
      hotelRead = null;
    saving = true;
    btn.disabled = true;
    btn.textContent = _t('documents.reisedokumente.speichere');
    try {
      if (editId) {
        const d = docs.find((x) => x.id === editId);
        if (!d) throw new Error(_t('documents.reisedokumente.dokumentNichtGefunden'));
        const next = Object.assign({}, d, { title, cat });
        await dbPut(await sealRecord(next));
        Object.assign(d, { title, cat });
        changedRef = !!d.ref;
        showToast(_t('documents.reisedokumente.dokumentAktualisiert'));
      } else {
        const pasted = document.getElementById('docPasteText');
        if (!pending && pasted && pasted.value.trim())
          pending = {
            file: new File([pasted.value], _t('rest.buchungDatei'), {
              type: 'text/plain',
            }),
            kind: 'mail',
          };
        if (!pending) {
          showToast(_t('documents.reisedokumente.bitteZuerstEinFotoPdf'));
          return;
        }
        const { blob, thumb } =
          pending.kind === 'pdf'
            ? await processPdf(pending.file)
            : pending.kind === 'mail'
              ? await processMail(pending.file)
              : await processImage(pending.file);
        const rec = {
          id: 'doc' + Date.now() + Math.random().toString(36).slice(2, 7),
          title,
          cat,
          kind: pending.kind,
          created: Date.now(),
          ref: presetRef,
          blob,
          thumb,
        };
        await dbPut(await sealRecord(rec));
        docs.push(normDoc(rec));
        changedRef = !!presetRef;
        if (presetRef) hotelRead = { id: rec.id, ref: presetRef };
        // Ohne Verknüpfung: Hotelbuchung über das Anreisedatum einer Station zuordnen (Mails, PDFs, Hotel-Kategorie)
        else if (
          cat === 'hotel' ||
          rec.kind === 'mail' ||
          (rec.kind === 'pdf' && cat !== 'passport')
        )
          hotelRead = { id: rec.id, ref: '' };
        showToast(_t('documents.reisedokumente.dokumentGespeichert'));
        askPersist();
      }
      editId = null;
      document.getElementById('modal-doc').close();
      render();
      if (changedRef) refsChanged();
      localChanged();
      if (hotelRead)
        setTimeout(
          () =>
            hotelRead.ref
              ? window.bookingRead?.suggest(hotelRead.id, hotelRead.ref)
              : window.bookingRead?.autoLink?.(hotelRead.id),
          300,
        );
    } catch (e) {
      console.warn('Dokument speichern fehlgeschlagen', e);
      showToast(
        '⚠️ ' +
          (e && e.message ? e.message : _t('documents.reisedokumente.speichernFehlgeschlagen')),
        5000,
      );
    } finally {
      saving = false;
      btn.disabled = false;
      btn.textContent = _t('documents.reisedokumente.speichern');
    }
  }
  async function del(id) {
    const idx = docs.findIndex((d) => d.id === id);
    if (idx < 0) return;
    haptic();
    const d = docs[idx];
    try {
      await dbDelete(id);
    } catch (e) {
      showToast('⚠️ ' + e.message);
      return;
    }
    docs.splice(docs.indexOf(d), 1);
    render();
    if (d.ref) refsChanged();
    localChanged();
    showUndoToast(
      _t('documents.reisedokumente.sliceGeloescht', { slice: d.title.slice(0, 40) }),
      async () => {
        if (docs.some((x) => x.id === id)) return;
        try {
          await dbPut(await sealRecord(d));
          docs.push(d);
          render();
          if (d.ref) refsChanged();
          localChanged();
        } catch (e) {
          showToast(
            _t('documents.reisedokumente.wiederherstellenFehlgeschlagenMessage', {
              message: e.message,
            }),
          );
        }
      },
    );
  }

  // ─── DOM aufbauen + Ereignisse ──────────────────────────────────────────
  function init() {
    const app = document.getElementById('app');
    if (!app || document.getElementById('modal-doc')) return;
    const html = () => `
    <dialog id="modal-doc" aria-labelledby="modal-doc-title">
        <h3 id="modal-doc-title">${_t('documents.reisedokumente.dokumentHinzufuegen')}</h3>
        <div class="dialog-body">
            <div class="doc-pick" id="docPick">
                <button type="button" class="btn btn-secondary doc-pick-btn" data-doc-pick="docFileCamera">${icon('camera', '📷')} ${_t('documents.reisedokumente.kamera')}</button>
                <button type="button" class="btn btn-secondary doc-pick-btn" data-doc-pick="docFileInput">${icon('folder-open', '📁')} ${_t('documents.reisedokumente.dateiPdf')}</button>
                <input type="file" id="docFileCamera" accept="image/*" capture="environment" hidden>
                <button type="button" class="btn btn-secondary doc-pick-btn" id="docPasteBtn">${icon('clipboard-text', '📋')} ${_t('documents.reisedokumente.textEinfuegen')}</button>
                <input type="file" id="docFileInput" accept="image/*,application/pdf,.eml,message/rfc822,.html,.htm,text/html,.txt,text/plain" hidden>
            </div>
            <div class="form-group" id="docPasteBox" hidden><label for="docPasteText">${_t('documents.reisedokumente.textDerBuchungsmail')}</label>
                <textarea id="docPasteText" rows="6" maxlength="60000" placeholder="${_t('documents.reisedokumente.mailOeffnenTextKopierenUnd')}"></textarea></div>
            <div class="doc-picked" id="docPicked" hidden></div>
            <div class="form-group"><label for="doc-title">${_t('documents.reisedokumente.titel')}</label><input type="text" id="doc-title" maxlength="${TITLE_MAX}" placeholder="${_t('documents.reisedokumente.zBReisepassFlugFra')}" autocomplete="off"></div>
            <div class="form-group"><label for="doc-cat">${_t('documents.reisedokumente.kategorie')}</label><select id="doc-cat">${CATS.map((c) => `<option value="${esc(c[0])}">${esc(c[3] + ' ' + _t(c[1]))}</option>`).join('')}</select></div>
            <p class="form-hint" id="docSizeHint">${_t('documents.reisedokumente.bilderWerdenAufMaxMax', { MAX_DIM })}</p>
        </div>
        <div class="dialog-actions">
            <button type="button" class="btn" id="docSaveBtn">${_t('documents.reisedokumente.speichern')}</button>
            <button type="button" class="btn btn-secondary" data-doc-close>${_t('documents.reisedokumente.abbrechen')}</button>
        </div>
    </dialog>
    <dialog id="modal-doc-viewer" class="doc-viewer" aria-labelledby="docViewerTitle">
        <div class="doc-viewer-bar">
            <h3 id="docViewerTitle"></h3>
            <button type="button" class="doc-viewer-close" data-doc-close aria-label="${_t('documents.reisedokumente.schliessen')}">${icon('x', '✕')}</button>
        </div>
        <div class="doc-viewer-wrap"><img id="docViewerImg" alt=""><div id="docViewerPdf" class="doc-viewer-pdf" hidden></div></div>
    </dialog>`;
    const build = () => {
      const tpl = document.createElement('template');
      tpl.innerHTML = html();
      return tpl.content;
    };
    app.appendChild(build());
    // Sprachwechsel: Beschriftungen der (geschlossenen) Dialoge austauschen, Felder und Ereignisse bleiben
    document.addEventListener('tp:langchange', () => {
      const fresh = build();
      ['modal-doc', 'modal-doc-viewer'].forEach((id) => {
        const now = document.getElementById(id),
          next = fresh.getElementById(id);
        if (!now || now.open) return;
        const sel = 'h3, button, label, option, #docSizeHint, textarea, input';
        const src = next.querySelectorAll(sel);
        now.querySelectorAll(sel).forEach((el, i) => {
          if (!/^(INPUT|TEXTAREA)$/.test(el.tagName)) el.innerHTML = src[i].innerHTML;
          for (const a of ['placeholder', 'aria-label'])
            if (src[i].hasAttribute(a)) el.setAttribute(a, src[i].getAttribute(a));
        });
      });
    });

    const dlg = document.getElementById('modal-doc'),
      viewer = document.getElementById('modal-doc-viewer');
    dlg.addEventListener('click', (e) => {
      const pick = e.target.closest('[data-doc-pick]');
      if (pick) {
        document.getElementById(pick.dataset.docPick)?.click();
        return;
      }
      if (e.target.closest('[data-doc-close]')) dlg.close();
    });
    ['docFileInput', 'docFileCamera'].forEach((id) =>
      document
        .getElementById(id)
        .addEventListener('change', (ev) => setPending(ev.target.files && ev.target.files[0])),
    );
    document.getElementById('docSaveBtn').addEventListener('click', save);
    document.getElementById('docPasteBtn').addEventListener('click', () => {
      const box = document.getElementById('docPasteBox');
      box.hidden = !box.hidden;
      if (!box.hidden) {
        setPending(null);
        const t = document.getElementById('doc-title');
        if (!t.value.trim()) t.value = _t('rest2.modA.buchungsmail');
        document.getElementById('docPasteText').focus();
      }
    });
    document.getElementById('doc-title').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        save();
      }
    });
    dlg.addEventListener('close', () => {
      setPending(null);
      editId = null;
      presetRef = '';
    });
    // Mail mit der installierten Web-App geteilt (Web Share Target, manifest.json): Text als Dokument anlegen
    try {
      const q = new URLSearchParams(location.search);
      if (q.has('share-target')) {
        const kind = q.get('share-target');
        history.replaceState(history.state, '', location.pathname + location.hash);
        if (kind === 'item') takeShared();
        else if (kind === 'error') setTimeout(() => openShared({ error: 'unreadable' }), 600);
        else {
          // Ältere Installationen teilen noch per Adresse (nur Text)
          const text = [q.get('text'), q.get('url')].filter(Boolean).join('\n').trim();
          if (text) setTimeout(() => openShared({ text, title: q.get('title') }), 600);
        }
      }
    } catch (e) {
      window.softErr?.(e);
    }
    initNativeShare();

    viewer.addEventListener('click', (e) => {
      if (e.target.closest('[data-doc-close]') || e.target === viewer) {
        viewer.close();
        return;
      }
      if (e.target.id === 'docViewerImg') e.target.classList.toggle('zoomed');
    });
    viewer.addEventListener('close', () => {
      const img = document.getElementById('docViewerImg');
      img.removeAttribute('src');
      pdfRun++;
      document.getElementById('docViewerPdf').replaceChildren();
      if (viewerUrl) {
        URL.revokeObjectURL(viewerUrl);
        viewerUrl = null;
      }
    });

    const view = document.getElementById('view-documents');
    view?.addEventListener('click', (e) => {
      const t = e.target.closest(
        '[data-doc-open],[data-doc-edit],[data-doc-del],[data-doc-add],[data-doc-retry]',
      );
      if (!t) return;
      if (t.dataset.docOpen) openDoc(t.dataset.docOpen);
      else if (t.dataset.docEdit) openEdit(t.dataset.docEdit);
      else if (t.dataset.docDel) del(t.dataset.docDel);
      else if (t.hasAttribute('data-doc-add'))
        openAdd({ title: t.dataset.title, cat: t.dataset.cat });
      else if (t.hasAttribute('data-doc-retry')) {
        state = 'idle';
        render();
      }
    });
    document.getElementById('docFab')?.addEventListener('click', openAdd);
    // Wurde die View schon beim Start (zuletzt geöffnete Seite) aktiviert, jetzt füllen
    if (view?.classList.contains('active')) render();
    // Stationsliste wurde evtl. vor diesem Skript gezeichnet: Anhänge-Zeilen nachziehen.
    if (typeof places !== 'undefined' && places.length) refsChanged();
  }

  // ─── Schnittstelle für Cloud-Sync und vollständiges Backup ───────────────
  // Dokumente bleiben lokal mit dem Geräteschlüssel verschlüsselt; für Drive und Backup
  // werden sie mit dem Sync-Passwort neu verschlüsselt (features/vault.js).
  const metaHash = (d) => [d.title, d.cat, d.ref || ''].join('\u0001');
  async function ensureLoaded() {
    if (state === 'idle' || state === 'loading') await load();
    if (state !== 'ready')
      throw (
        loadError || new Error(_t('documents.reisedokumente.dokumentenSpeicherNichtVerfuegbar'))
      );
  }
  function localChanged() {
    try {
      window.TripPlannerSync?.docsChanged?.();
    } catch (e) {
      window.softErr?.(e);
    }
  }
  const syncApi = {
    async list() {
      await ensureLoaded();
      return docs.map((d) => ({ id: d.id, h: metaHash(d) }));
    },
    async all() {
      await ensureLoaded();
      return docs.slice();
    },
    async get(id) {
      await ensureLoaded();
      return docs.find((d) => d.id === id) || null;
    },
    // Dokument aus Drive/Backup übernehmen (ersetzt ein vorhandenes mit gleicher ID).
    async put(raw) {
      await ensureLoaded();
      const d = normDoc(raw);
      if (!d) throw new Error(_t('documents.reisedokumente.ungueltigesDokument'));
      await dbPut(await sealRecord(d));
      const i = docs.findIndex((x) => x.id === d.id);
      if (i >= 0) docs[i] = d;
      else docs.push(d);
      return metaHash(d);
    },
    async remove(id) {
      await ensureLoaded();
      const i = docs.findIndex((x) => x.id === id);
      if (i < 0) return;
      await dbDelete(id);
      docs.splice(i, 1);
    },
    refresh() {
      render();
      refsChanged();
    },
    unreadable: () => unreadableCount,
    // Dokumente einer bestimmten Reise (Datenbankname wie tripDbName) lesen bzw. dort ablegen
    tripDocs: readTripDocs,
    putTripDoc: writeTripDoc,
    tripStore,
    dbName: DB_NAME,
  };

  // Anhänge außerhalb der Dokumente-Seite (Stationen, Tagesplan): öffnen und hinzufügen per data-Attribut.
  document.addEventListener('click', (e) => {
    const t = e.target.closest?.('[data-att-open],[data-att-add],[data-att-del],[data-att-scan]');
    if (!t || t.closest('#view-documents')) return;
    if (t.dataset.attOpen) openDoc(t.dataset.attOpen);
    else if (t.dataset.attDel) del(t.dataset.attDel);
    else if (t.dataset.attScan) window.bookingRead?.scanRef(t.dataset.attScan, t.dataset.attDoc);
    else openAdd({ ref: t.dataset.attAdd, cat: t.dataset.attCat, title: t.dataset.attTitle });
  });
  // Für Prüfungen, die alle Anhänge kennen müssen: true, sobald geladen (false bei Ladefehler).
  async function whenLoaded() {
    if (state === 'idle') await load();
    else if (loadP) await loadP;
    return state === 'ready';
  }
  // Verknüpfung nachträglich setzen (Hotelbuchung über das Anreisedatum einer Station zugeordnet)
  async function setRef(id, ref) {
    const d = docs.find((x) => x.id === id);
    if (!d || !REF_RE.test(ref)) return false;
    await dbPut(await sealRecord(Object.assign({}, d, { ref })));
    d.ref = ref;
    render();
    refsChanged();
    localChanged();
    return true;
  }
  window.documentsFeature = {
    render,
    setRef,
    openShared,
    openAdd: () => openAdd(),
    attach: openAdd,
    byRef,
    whenLoaded,
    open: openDoc,
    sync: syncApi,
    remove: (id) => del(id),
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
