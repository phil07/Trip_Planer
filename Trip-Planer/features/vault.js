// ─── TRESOR: Verschlüsselung für Cloud-Sync und vollständiges Backup ─────────
// Aus dem Sync-Passwort entsteht per PBKDF2 ein AES-256-GCM-Schlüssel. Das Passwort selbst
// wird nirgends gespeichert. Der Schlüssel liegt (nicht exportierbar) in IndexedDB dieses
// Geräts; das Salt und ein Prüfwert liegen in Google Drive (tp-vault.json), damit weitere
// Geräte mit demselben Passwort denselben Schlüssel ableiten können.
// Ohne Passwort sind Cloud-Kopie und Backups nicht lesbar – es gibt keine Hintertür.
(function () {
  'use strict';
  const DB_NAME = 'tp_vault',
    STORE = 'kv',
    ITER = 600000, // Runden für NEUE Tresore und Backups; steht in jeder Datei, darf also erhöht werden
    ITER_MIN = 600000, // so rechneten alle Dateien ohne eigene Angabe; darunter wird nichts angenommen
    ITER_MAX = 20000000, // Schutz vor einer manipulierten Datei, die das Gerät minutenlang rechnen ließe
    CHECK = 'trip-planer-vault';
  const te = new TextEncoder(),
    td = new TextDecoder();

  // ─── Hilfen ───────────────────────────────────────────────────────────
  function b64(bytes) {
    const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000)
      s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function unb64(str) {
    const s = atob(String(str || '')),
      u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u;
  }
  const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
  const supported = () => !!(window.crypto && crypto.subtle && window.indexedDB);

  function db() {
    return new Promise((resolve, reject) => {
      let req;
      try {
        req = indexedDB.open(DB_NAME, 1);
      } catch (e) {
        reject(e);
        return;
      }
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function kv(mode, fn) {
    const d = await db();
    try {
      return await new Promise((resolve, reject) => {
        const tx = d.transaction(STORE, mode),
          req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req ? req.result : undefined);
        tx.onabort = tx.onerror = () => reject(tx.error);
      });
    } finally {
      d.close();
    }
  }

  // Rundenzahl aus einer Datei: ohne Angabe die bisherige, außerhalb der Grenzen ein Fehler (nie still schwächer)
  function iterOf(v) {
    if (v == null) return ITER_MIN;
    if (Number.isInteger(v) && v >= ITER_MIN && v <= ITER_MAX) return v;
    const e = new Error(_t('vault.tresorVerschluesselungFuer.rundenUngueltig'));
    e.code = 'corrupt';
    throw e;
  }
  async function derive(password, salt, iterations) {
    const base = await crypto.subtle.importKey('raw', te.encode(password), 'PBKDF2', false, [
      'deriveKey',
    ]);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  }
  // aad: Klartext-Kopf, den AES-GCM mit absichert (verändert → lässt sich nicht öffnen)
  const gcm = (iv, aad) => (aad ? { name: 'AES-GCM', iv, additionalData: aad } : { name: 'AES-GCM', iv }); // prettier-ignore
  async function encWith(key, bytes, aad) {
    const iv = rand(12);
    return {
      iv,
      ct: new Uint8Array(await crypto.subtle.encrypt(gcm(iv, aad), key, bytes)),
    };
  }
  async function decWith(key, iv, ct, aad) {
    try {
      return new Uint8Array(await crypto.subtle.decrypt(gcm(iv, aad), key, ct));
    } catch (e) {
      const err = new Error(
        _t('vault.tresorVerschluesselungFuer.entschluesselnFehlgeschlagenFalschesPasswortOder'),
      );
      err.code = 'bad-key';
      throw err;
    }
  }

  // ─── Schlüssel dieses Geräts ──────────────────────────────────────────
  // Ohne Fingerabdruck liegt der Schlüssel dauerhaft in IndexedDB. Mit Fingerabdruck (nur
  // Android-App) liegt stattdessen das Passwort im Android-Keystore hinter dem Fingerabdruck;
  // der daraus abgeleitete Schlüssel lebt nur im Speicher und wird nach einer Pause wieder
  // verworfen („gesperrt“). Ver- und Entschlüsseln fragen dann erneut nach dem Finger.
  // Schlüsselpaar (seit v387): Hochladen verschlüsselt mit dem öffentlichen Schlüssel – dafür
  // braucht es weder Passwort noch Finger. Lesen braucht den geheimen Schlüssel, der in der
  // Tresor-Datei mit dem Passwort-Schlüssel verschlüsselt liegt (privIv/privCt).
  let keyP = null,
    memKey = null,
    memPriv = null,
    bioMeta,
    bioP = null,
    lockTimer = null,
    pubP = null,
    privP = null;
  const RSA = { name: 'RSA-OAEP', hash: 'SHA-256' };
  function getPub() {
    if (!supported()) return Promise.resolve(null);
    if (!pubP)
      pubP = kv('readonly', (st) => st.get('pub'))
        .then((r) => r || null)
        .catch(() => null);
    return pubP;
  }
  function getPrivStored() {
    if (memPriv) return Promise.resolve(memPriv);
    if (!privP)
      privP = kv('readonly', (st) => st.get('priv'))
        .then((r) => (r && r.key) || null)
        .catch(() => null);
    return privP;
  }
  async function importPub(spki) {
    return crypto.subtle.importKey('spki', unb64(spki), RSA, true, ['encrypt', 'wrapKey']);
  }
  async function storePub(spki) {
    const key = await importPub(spki);
    const rec = { id: 'pub', key, spki };
    await kv('readwrite', (st) => st.put(rec));
    pubP = Promise.resolve(rec);
  }
  // Geheimen Schlüssel aus der Tresor-Datei holen (braucht den Passwort-Schlüssel)
  async function privFrom(meta, symKey) {
    if (!meta || !meta.privCt || !symKey) return null;
    const pk = await decWith(symKey, unb64(meta.privIv), unb64(meta.privCt));
    return crypto.subtle.importKey('pkcs8', pk, RSA, false, ['decrypt', 'unwrapKey']);
  }
  async function storePriv(priv) {
    if (!priv) return;
    if (await bioEnabled()) {
      memPriv = priv;
      return;
    }
    await kv('readwrite', (st) => st.put({ id: 'priv', key: priv }));
    privP = Promise.resolve(priv);
  }
  // Neues Schlüsselpaar; der geheime Teil wird mit dem Passwort-Schlüssel verschlüsselt.
  async function newKeypair(symKey) {
    const kp = await crypto.subtle.generateKey(
      Object.assign({ modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }, RSA),
      true,
      ['encrypt', 'decrypt', 'wrapKey', 'unwrapKey'],
    );
    const spki = b64(await crypto.subtle.exportKey('spki', kp.publicKey));
    const pk = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey));
    const c = await encWith(symKey, pk);
    const priv = await crypto.subtle.importKey('pkcs8', pk, RSA, false, ['decrypt', 'unwrapKey']);
    pk.fill(0);
    return { add: { pub: spki, privIv: b64(c.iv), privCt: b64(c.ct) }, priv };
  }
  const LOCK_AFTER_MS = 5 * 60 * 1000;
  function getKey() {
    if (!supported()) return Promise.resolve(null);
    if (memKey) return Promise.resolve(memKey);
    if (!keyP)
      keyP = kv('readonly', (st) => st.get('key'))
        .then((r) => (r && r.key) || null)
        .catch(() => null);
    return keyP;
  }
  // registerPlugin darf pro Name nur einmal laufen – jeder weitere Aufruf warnt in der Konsole
  // („already registered“). Den Proxy deshalb merken statt bei jedem Zugriff neu zu registrieren.
  let bioProxy = null;
  const bioPlugin = () => {
    const C = window.Capacitor;
    if (!C || !C.isNativePlatform || !C.isNativePlatform()) return null;
    if (bioProxy) return bioProxy;
    try {
      bioProxy = C.registerPlugin
        ? C.registerPlugin('BiometricVault')
        : C.Plugins && C.Plugins.BiometricVault;
    } catch (e) {
      bioProxy = (C.Plugins && C.Plugins.BiometricVault) || null;
    }
    return bioProxy || null;
  };
  async function bioAvailable() {
    const P = bioPlugin();
    if (!P || !supported()) return false;
    try {
      return !!(await P.isAvailable()).available;
    } catch (e) {
      return false;
    }
  }
  async function getBio() {
    if (bioMeta === undefined)
      bioMeta = await kv('readonly', (st) => st.get('bio'))
        .then((r) => r || null)
        .catch(() => null);
    return bioMeta;
  }
  const bioEnabled = async () => !!(await getBio());
  async function checkKey(password, meta) {
    const key = await derive(password, unb64(meta.salt), iterOf(meta.iter));
    let ok = false;
    try {
      ok = td.decode(await decWith(key, unb64(meta.iv), unb64(meta.check))) === CHECK;
    } catch (e) {
      window.softErr?.(e);
    }
    if (!ok) {
      const e = new Error(_t('vault.tresorVerschluesselungFuer.falschesPasswort'));
      e.code = 'bad-key';
      throw e;
    }
    return key;
  }
  function keepUnlocked(key, priv) {
    memKey = key;
    if (priv) memPriv = priv;
    clearTimeout(lockTimer);
  }
  function lock() {
    if (bioMeta) {
      memKey = null;
      memPriv = null;
    }
  }
  document.addEventListener('visibilitychange', () => {
    clearTimeout(lockTimer);
    if (document.hidden && memKey && bioMeta) lockTimer = setTimeout(lock, LOCK_AFTER_MS);
  });
  // Fingerabdruck abfragen; bei Abbruch („Passwort verwenden“) oder geänderten Fingerabdrücken
  // ersatzweise das Passwort. Mehrere gleichzeitige Anfragen teilen sich eine Abfrage.
  const bioText = () => ({
    subtitle: _t('vault.bio.untertitel'),
    cancel: _t('vault.bio.passwort'),
  });
  function unlockBio() {
    if (bioP) return bioP;
    bioP = (async () => {
      const meta = await getBio();
      if (!meta) return null;
      const P = bioPlugin();
      let pw = null,
        reason = '';
      if (P) {
        try {
          pw =
            (await P.load({ id: 'sync', title: _t('vault.bio.entsperren'), ...bioText() }))
              .secret || null;
        } catch (e) {
          reason = (e && (e.code || e.message)) || '';
        }
      }
      const open = async (word) => {
        const k = await checkKey(word, meta);
        keepUnlocked(k, await privFrom(meta, k).catch(() => null));
        return k;
      };
      if (pw) {
        try {
          return await open(pw);
        } catch (e) {
          pw = null;
        }
      }
      for (;;) {
        const typed = await askPassword({
          title: _t('vault.tresorVerschluesselungFuer.syncPasswortEingeben'),
          action: _t('vault.bio.aktion'),
          bio: false,
          hint: /INVALIDATED/.test(reason)
            ? _t('vault.tresorVerschluesselungFuer.dieFingerabdrueckeAufDiesemGeraet')
            : _t('vault.tresorVerschluesselungFuer.zumVerUndEntschluesselnDeiner'),
        });
        if (!typed) return null;
        try {
          const k = await open(typed);
          if (P && /INVALIDATED|NOT_FOUND/.test(reason))
            P.save({
              id: 'sync',
              secret: typed,
              title: _t('vault.tresorVerschluesselungFuer.fingerabdruckNeuHinterlegen'),
              ...bioText(),
            }).catch(() => {});
          return k;
        } catch (e) {
          reason = '';
        }
      }
    })().finally(() => {
      bioP = null;
    });
    return bioP;
  }
  // Fingerabdruck einschalten: Passwort prüfen, hinter dem Fingerabdruck ablegen und den
  // dauerhaften Schlüssel aus IndexedDB löschen. meta = Tresor-Datei aus Google Drive.
  async function enableBiometric(password, meta) {
    const P = bioPlugin();
    if (!P) throw new Error(_t('vault.tresorVerschluesselungFuer.fingerabdruckGibtEsNurIn'));
    if (!meta || !meta.salt || !meta.check)
      throw new Error(_t('vault.tresorVerschluesselungFuer.tresorDateiInGoogleDrive'));
    const key = await checkKey(password, meta);
    const priv = await privFrom(meta, key).catch(() => null);
    await P.save({
      id: 'sync',
      secret: password,
      title: _t('vault.tresorVerschluesselungFuer.fingerabdruckFuerDieVerschluesselung'),
      ...bioText(),
    });
    const rec = { id: 'bio', iter: meta.iter, salt: meta.salt, iv: meta.iv, check: meta.check };
    if (meta.privCt)
      Object.assign(rec, { pub: meta.pub, privIv: meta.privIv, privCt: meta.privCt });
    await kv('readwrite', (st) => st.put(rec));
    bioMeta = rec;
    if (meta.pub) await storePub(meta.pub);
    await kv('readwrite', (st) => {
      st.delete('key');
      return st.delete('priv');
    }).catch(() => {});
    keyP = Promise.resolve(null);
    privP = Promise.resolve(null);
    keepUnlocked(key, priv);
  }
  // Fingerabdruck ausschalten: Schlüssel wieder dauerhaft auf dem Gerät ablegen.
  async function disableBiometric() {
    const key = await need();
    const priv = await getPrivStored();
    await kv('readwrite', (st) => st.delete('bio')).catch(() => {});
    bioMeta = null;
    await storeKey(key);
    if (priv) {
      await kv('readwrite', (st) => st.put({ id: 'priv', key: priv }));
      privP = Promise.resolve(priv);
    }
    memKey = null;
    memPriv = null;
    const P = bioPlugin();
    if (P) await P.remove({ id: 'sync' }).catch(() => {});
  }
  // Passwort per Fingerabdruck holen (z. B. für das vollständige Backup); null bei Abbruch.
  async function bioPassword() {
    const P = bioPlugin();
    if (!P || !(await bioEnabled())) return null;
    try {
      return (
        (await P.load({ id: 'sync', title: _t('vault.bio.freigeben'), ...bioText() })).secret ||
        null
      );
    } catch (e) {
      return null;
    }
  }
  async function storeKey(key) {
    if (await bioEnabled()) {
      keepUnlocked(key);
      return;
    } // mit Fingerabdruck nur im Speicher
    await kv('readwrite', (st) => st.put({ id: 'key', key }));
    keyP = Promise.resolve(key);
  }
  async function need() {
    let k = await getKey();
    // Gesperrt: nur bei vom Nutzer angestoßenen Aktionen nach dem Finger fragen – der
    // automatische Abgleich (Start, Intervall) wartet stattdessen (sync.js setzt das Tor).
    if (!k && (await bioEnabled())) {
      const gate = window.tripVaultPromptGate;
      if (typeof gate !== 'function' || gate()) k = await unlockBio();
      else {
        const e = new Error(
          _t('vault.tresorVerschluesselungFuer.verschluesselungGesperrtZumAbgleichenMit'),
        );
        e.code = 'locked';
        throw e;
      }
    }
    if (!k) {
      const e = new Error(_t('vault.tresorVerschluesselungFuer.syncPasswortFehltAufDiesem'));
      e.code = 'need-password';
      throw e;
    }
    return k;
  }
  // Geheimer Schlüssel zum Lesen (Schlüsselpaar-Dateien); entsperrt bei Bedarf wie need()
  async function needPriv() {
    let p = await getPrivStored();
    if (!p) {
      await need();
      p = await getPrivStored();
    }
    if (!p) {
      const e = new Error(
        _t('vault.tresorVerschluesselungFuer.schluesselZumEntschluesselnFehltAuf'),
      );
      e.code = 'need-password';
      throw e;
    }
    return p;
  }
  // Abgleich mit der Tresor-Datei in Drive (sync.js, einmal pro Sitzung): öffentlichen Schlüssel
  // übernehmen, geheimen Teil ablegen, sobald der Passwort-Schlüssel ohne Rückfrage da ist. Fehlt
  // in Drive noch ein Schlüsselpaar, wird es erzeugt – Rückgabe ist dann die neue Tresor-Datei.
  async function ensureKeypair(meta) {
    if (!supported() || !meta || !meta.salt) return null;
    const sym = await getKey();
    if (meta.pub) {
      const have = await getPub();
      if (!have || have.spki !== meta.pub) await storePub(meta.pub);
      if (sym && !(await getPrivStored()))
        await storePriv(await privFrom(meta, sym).catch(() => null));
      const b = await getBio();
      if (b && !b.privCt && meta.privCt) {
        const rec = Object.assign({}, b, {
          pub: meta.pub,
          privIv: meta.privIv,
          privCt: meta.privCt,
        });
        await kv('readwrite', (st) => st.put(rec));
        bioMeta = rec;
      }
      return null;
    }
    if (!sym) return null; // gesperrt: später
    const kp = await newKeypair(sym);
    await storePub(kp.add.pub);
    await storePriv(kp.priv);
    const b = await getBio();
    if (b) {
      const rec = Object.assign({}, b, kp.add);
      await kv('readwrite', (st) => st.put(rec));
      bioMeta = rec;
    }
    return Object.assign({}, meta, kp.add, { v: 2 });
  }
  const hasKey = async () => !!(await getKey()) || (await bioEnabled());
  // Neues Passwort: liefert die Tresor-Datei (Salt + Prüfwert) für Google Drive.
  async function create(password) {
    const salt = rand(16),
      key = await derive(password, salt, ITER);
    const c = await encWith(key, te.encode(CHECK));
    await storeKey(key);
    const kp = await newKeypair(key);
    await storePub(kp.add.pub);
    await storePriv(kp.priv);
    return Object.assign(
      {
        app: 'trip-planer-vault',
        v: 2,
        iter: ITER,
        salt: b64(salt),
        iv: b64(c.iv),
        check: b64(c.ct),
      },
      kp.add,
    );
  }
  // Weiteres Gerät: Passwort gegen die Tresor-Datei prüfen und Schlüssel merken.
  async function unlock(password, meta) {
    if (!meta || meta.app !== 'trip-planer-vault' || !meta.salt || !meta.check)
      throw new Error(_t('vault.tresorVerschluesselungFuer.tresorDateiInGoogleDrive'));
    const key = await checkKey(password, meta);
    await storeKey(key);
    if (meta.pub) {
      await storePub(meta.pub);
      await storePriv(await privFrom(meta, key).catch(() => null));
    }
  }
  async function forget() {
    for (const id of ['key', 'bio', 'pub', 'priv'])
      await kv('readwrite', (st) => st.delete(id)).catch(() => {});
    const P = bioPlugin();
    if (P && bioMeta) P.remove({ id: 'sync' }).catch(() => {});
    keyP = Promise.resolve(null);
    pubP = Promise.resolve(null);
    privP = Promise.resolve(null);
    memKey = null;
    memPriv = null;
    bioMeta = null;
  }

  // ─── Ver-/Entschlüsseln mit dem Geräteschlüssel ───────────────────────
  // Mit Schlüsselpaar: zufälliger AES-Schlüssel je Datei, eingewickelt mit dem öffentlichen
  // Schlüssel – kein Passwort, kein Finger. Ohne Schlüsselpaar (alter Tresor): wie bisher.
  async function sealHybrid(bytes) {
    const pub = await getPub();
    if (!pub) return null;
    const aes = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
      'encrypt',
      'decrypt',
    ]);
    const wrapped = new Uint8Array(await crypto.subtle.wrapKey('raw', aes, pub.key, RSA));
    const c = await encWith(aes, bytes);
    return { wrapped, iv: c.iv, ct: c.ct };
  }
  async function openHybrid(wrapped, iv, ct) {
    const priv = await needPriv();
    let aes;
    try {
      aes = await crypto.subtle.unwrapKey('raw', wrapped, priv, RSA, { name: 'AES-GCM' }, false, [
        'decrypt',
      ]);
    } catch (e) {
      const err = new Error(
        _t('vault.tresorVerschluesselungFuer.entschluesselnFehlgeschlagenFalscherSchluesselOder'),
      );
      err.code = 'bad-key';
      throw err;
    }
    return decWith(aes, iv, ct);
  }
  const canSealSilently = async () => !!(await getPub());
  async function encryptJson(obj) {
    const plain = te.encode(JSON.stringify(obj));
    const h = await sealHybrid(plain);
    if (h) return { v: 2, k: b64(h.wrapped), iv: b64(h.iv), ct: b64(h.ct) };
    const c = await encWith(await need(), plain);
    return { iv: b64(c.iv), ct: b64(c.ct) };
  }
  async function decryptJson(box) {
    const u =
      box.v === 2
        ? await openHybrid(unb64(box.k), unb64(box.iv), unb64(box.ct))
        : await decWith(await need(), unb64(box.iv), unb64(box.ct));
    return JSON.parse(td.decode(u));
  }
  // Binär alt: 12 Byte IV + Geheimtext. Neu: "TPE2" + 2 Byte Länge + eingewickelter Schlüssel + IV + Geheimtext.
  const MAGIC2 = te.encode('TPE2');
  async function encryptBytes(bytes) {
    const h = await sealHybrid(bytes);
    if (h) {
      const out = new Uint8Array(6 + h.wrapped.length + 12 + h.ct.length);
      out.set(MAGIC2);
      new DataView(out.buffer).setUint16(4, h.wrapped.length);
      out.set(h.wrapped, 6);
      out.set(h.iv, 6 + h.wrapped.length);
      out.set(h.ct, 18 + h.wrapped.length);
      return out;
    }
    const c = await encWith(await need(), bytes);
    const out = new Uint8Array(12 + c.ct.length);
    out.set(c.iv);
    out.set(c.ct, 12);
    return out;
  }
  async function decryptBytes(bytes) {
    const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (u.length < 13) {
      const e = new Error(_t('vault.tresorVerschluesselungFuer.dateiIstLeerOderBeschaedigt'));
      e.code = 'bad-key';
      throw e;
    }
    if (u.length > 18 && MAGIC2.every((b, i) => u[i] === b)) {
      const n = new DataView(u.buffer, u.byteOffset, u.byteLength).getUint16(4);
      if (6 + n + 12 < u.length) {
        try {
          return await openHybrid(
            u.subarray(6, 6 + n),
            u.subarray(6 + n, 18 + n),
            u.subarray(18 + n),
          );
        } catch (e) {
          if (e.code !== 'bad-key') throw e;
        } // sehr selten: alte Datei, deren IV zufällig so beginnt
      }
    }
    return decWith(await need(), u.subarray(0, 12), u.subarray(12));
  }

  // ─── Dokument-Paket: [4 Byte Kopflänge][Kopf als JSON][Datei][Vorschau] ─
  async function packDoc(d) {
    const head = te.encode(
      JSON.stringify({
        id: d.id,
        title: d.title,
        cat: d.cat,
        kind: d.kind,
        created: d.created,
        ref: d.ref || '',
        blobType: d.blob.type || '',
        blobSize: d.blob.size,
        thumbType: d.thumb ? d.thumb.type || '' : '',
        thumbSize: d.thumb ? d.thumb.size : 0,
      }),
    );
    const blob = new Uint8Array(await d.blob.arrayBuffer());
    const thumb = d.thumb ? new Uint8Array(await d.thumb.arrayBuffer()) : new Uint8Array(0);
    const out = new Uint8Array(4 + head.length + blob.length + thumb.length);
    new DataView(out.buffer).setUint32(0, head.length);
    out.set(head, 4);
    out.set(blob, 4 + head.length);
    out.set(thumb, 4 + head.length + blob.length);
    return out;
  }
  function unpackDoc(u, offset = 0) {
    const view = new DataView(u.buffer, u.byteOffset, u.byteLength);
    const hl = view.getUint32(offset);
    const h = JSON.parse(td.decode(u.subarray(offset + 4, offset + 4 + hl)));
    let p = offset + 4 + hl;
    const blob = new Blob([u.slice(p, p + h.blobSize)], { type: h.blobType });
    p += h.blobSize;
    const thumb = h.thumbSize
      ? new Blob([u.slice(p, p + h.thumbSize)], { type: h.thumbType })
      : null;
    p += h.thumbSize;
    return {
      doc: {
        id: h.id,
        title: h.title,
        cat: h.cat,
        kind: h.kind,
        created: h.created,
        ref: h.ref,
        blob,
        thumb,
      },
      end: p,
    };
  }

  // ─── Tagebuchfoto-Paket: [4 Byte Kopflänge][Kopf als JSON][Bild][Vorschau] ─
  // Bild und Vorschau unverändert (gleiche Bytes, gleicher MIME-Typ); sha = SHA-256 des Bildes zur Prüfung.
  const hex = (buf) =>
    Array.from(new Uint8Array(buf), (x) => x.toString(16).padStart(2, '0')).join('');
  const sha256 = async (bytes) => hex(await crypto.subtle.digest('SHA-256', bytes));
  async function packPhoto(rec) {
    const blob = new Uint8Array(await rec.blob.arrayBuffer());
    const thumb =
      rec.thumb instanceof Blob ? new Uint8Array(await rec.thumb.arrayBuffer()) : new Uint8Array(0);
    const head = te.encode(
      JSON.stringify({
        id: rec.id,
        type: rec.blob.type || '',
        size: blob.length,
        thumbType: rec.thumb instanceof Blob ? rec.thumb.type || '' : '',
        thumbSize: thumb.length,
        w: rec.w,
        h: rec.h,
        created: rec.created,
        name: typeof rec.name === 'string' ? rec.name : '',
        sha: rec.sha || (await sha256(blob)),
      }),
    );
    const out = new Uint8Array(4 + head.length + blob.length + thumb.length);
    new DataView(out.buffer).setUint32(0, head.length);
    out.set(head, 4);
    out.set(blob, 4 + head.length);
    out.set(thumb, 4 + head.length + blob.length);
    return out;
  }
  function unpackPhoto(u, offset) {
    const view = new DataView(u.buffer, u.byteOffset, u.byteLength);
    const hl = view.getUint32(offset);
    const h = JSON.parse(td.decode(u.subarray(offset + 4, offset + 4 + hl)));
    let p = offset + 4 + hl;
    if (
      !Number.isInteger(h.size) ||
      h.size < 0 ||
      !Number.isInteger(h.thumbSize) ||
      h.thumbSize < 0
    )
      throw new Error(_t('vault.tresorVerschluesselungFuer.fotokopfUngueltig'));
    const bytes = u.slice(p, p + h.size);
    p += h.size;
    const thumb = h.thumbSize
      ? new Blob([u.slice(p, p + h.thumbSize)], { type: h.thumbType })
      : null;
    p += h.thumbSize;
    return {
      photo: {
        id: h.id,
        w: h.w,
        h: h.h,
        created: h.created,
        name: h.name || '',
        sha: h.sha || '',
        type: h.type || '',
        bytes,
        thumb,
      },
      end: p,
    };
  }

  // ─── Vollständiges Backup (eine Datei, eigenes Salt, Passwort beim Öffnen) ─
  // Aufbau: "TPBK2" + Runden (4, Big Endian) + Salt(16) + IV(12) + Geheimtext; Kennung, Runden und Salt sind
  // mit abgesichert (additionalData). Bis v490: "TPBK1" + Salt + IV + Geheimtext, immer 600.000 Runden – bleibt lesbar.
  // Geheimtext von [4 Byte Länge][JSON-Nutzdaten][Dokument-Pakete …][Foto-Pakete …]
  // Foto-Pakete gibt es ab Backup-Format 3 (photoCount im Kopf); ältere Dateien enden nach den Dokumenten.
  const MAGIC_V1 = te.encode('TPBK1'),
    MAGIC = te.encode('TPBK2');
  async function buildBackup(password, payload, docs, photos) {
    photos = photos || [];
    const head = te.encode(
      JSON.stringify(
        Object.assign(
          {},
          payload,
          { docCount: docs.length },
          photos.length ? { photoCount: photos.length } : {},
        ),
      ),
    );
    const packs = [];
    for (const d of docs) packs.push(await packDoc(d));
    for (const ph of photos) packs.push(await packPhoto(ph));
    const plain = new Uint8Array(4 + head.length + packs.reduce((n, p) => n + p.length, 0));
    new DataView(plain.buffer).setUint32(0, head.length);
    plain.set(head, 4);
    let p = 4 + head.length;
    packs.forEach((x) => {
      plain.set(x, p);
      p += x.length;
    });
    const salt = rand(16),
      header = new Uint8Array(25);
    header.set(MAGIC);
    new DataView(header.buffer).setUint32(5, ITER);
    header.set(salt, 9);
    const c = await encWith(await derive(password, salt, ITER), plain, header);
    return new Blob([header, c.iv, c.ct], { type: 'application/octet-stream' });
  }
  function isBackup(u) {
    const is = (m) => m.every((b, i) => u[i] === b);
    return (u.length > 33 && is(MAGIC_V1)) || (u.length > 37 && is(MAGIC));
  }
  async function openContainer(password, u) {
    if (u[4] === MAGIC_V1[4])
      return decWith(await derive(password, u.subarray(5, 21), ITER_MIN), u.subarray(21, 33), u.subarray(33)); // prettier-ignore
    const iter = iterOf(new DataView(u.buffer, u.byteOffset, u.byteLength).getUint32(5));
    return decWith(await derive(password, u.subarray(9, 25), iter), u.subarray(25, 37), u.subarray(37), u.subarray(0, 25)); // prettier-ignore
  }
  async function openBackup(password, bytes) {
    const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (!isBackup(u))
      throw new Error(_t('vault.tresorVerschluesselungFuer.keineVollstaendigeBackupDatei'));
    // AES-GCM prüft die Unversehrtheit: falsches Passwort und veränderte Bytes fallen hier auf (bad-key).
    const plain = await openContainer(password, u);
    const corrupt = (msg) => {
      const e = new Error(msg);
      e.code = 'corrupt';
      return e;
    };
    let payload,
      docs = [],
      photos = [],
      p;
    try {
      const hl = new DataView(plain.buffer, plain.byteOffset, plain.byteLength).getUint32(0);
      if (hl <= 0 || 4 + hl > plain.length)
        throw corrupt(_t('vault.tresorVerschluesselungFuer.backupKopfBeschaedigt'));
      payload = JSON.parse(td.decode(plain.subarray(4, 4 + hl)));
      p = 4 + hl;
      const n =
        Number.isInteger(payload && payload.docCount) && payload.docCount >= 0
          ? payload.docCount
          : 0;
      for (let i = 0; i < n; i++) {
        if (p >= plain.length)
          throw corrupt(_t('vault.tresorVerschluesselungFuer.backupUnvollstaendigIVonN', { i, n }));
        const r = unpackDoc(plain, p);
        if (r.end > plain.length)
          throw corrupt(
            _t('vault.tresorVerschluesselungFuer.backupUnvollstaendigDokumentAbgeschnitten'),
          );
        docs.push(r.doc);
        p = r.end;
      }
      const np =
        Number.isInteger(payload && payload.photoCount) && payload.photoCount >= 0
          ? payload.photoCount
          : 0;
      for (let i = 0; i < np; i++) {
        if (p >= plain.length)
          throw corrupt(
            _t('vault.tresorVerschluesselungFuer.backupUnvollstaendigIVonNp', { i, np }),
          );
        const r = unpackPhoto(plain, p);
        if (r.end > plain.length)
          throw corrupt(
            _t('vault.tresorVerschluesselungFuer.backupUnvollstaendigFotoAbgeschnitten'),
          );
        photos.push(r.photo);
        p = r.end;
      }
    } catch (e) {
      throw e.code === 'corrupt'
        ? e
        : corrupt(_t('vault.tresorVerschluesselungFuer.backupDateiBeschaedigtOderUnbekanntes'));
    }
    if (p !== plain.length)
      throw corrupt(_t('vault.tresorVerschluesselungFuer.backupDateiEnthaeltUnerwarteteDaten'));
    // Jedes Foto gegen seine Prüfsumme prüfen: beschädigte werden gemeldet, nicht still übernommen.
    for (const ph of photos) {
      ph.ok = !!ph.sha && (await sha256(ph.bytes)) === ph.sha;
      ph.blob = new Blob([ph.bytes], { type: ph.type });
      delete ph.bytes;
    }
    return { payload, docs, photos };
  }

  // ─── Passwortstärke (nur Hinweis beim Festlegen) ──────────────────────
  // Geschätzte Bits: Wörter zählen je Buchstabe wenig, Zufallszeichen viel; Jahreszahlen, Reihen
  // (1234, qwertz), Wiederholungen und Allerwelts-Passwörter fast nichts. Bleibt auf dem Gerät, wird
  // weder gespeichert noch protokolliert. Es gibt keine Pflicht: bestehende Passwörter gelten weiter.
  const ROWS =
    'abcdefghijklmnopqrstuvwxyz 01234567890 qwertzuiopü qwertyuiop asdfghjklöä yxcvbnm zxcvbnm';
  const COMMON =
    /passwor[td]|kennwort|geheim|secret|hallo|hello|welcome|willkommen|admin|login|schatz|iloveyou|letmein|monkey|dragon|urlaub|reise|travel|trip|planer|planner|backup|sync|japan/g;
  function strengthBits(pw) {
    let bits = 0;
    let s = String(pw || '');
    const cut = (re, value) => (s = s.replace(re, () => ((bits += value), '\u0000')));
    s = s.replace(/(.+?)\1{2,}/gu, '$1'); // aaaaaa, abababab
    // Reihen auf der Tastatur, im Alphabet und bei Zahlen, vorwärts und rückwärts
    const rows = ROWS + ' ' + [...ROWS].reverse().join('');
    for (let i = 0; i < s.length; i++) {
      let n = 0;
      while (i + n < s.length && rows.includes(s.slice(i, i + n + 1).toLowerCase())) n++;
      if (n >= 4) {
        s = s.slice(0, i) + '\u0000' + s.slice(i + n);
        bits += 5;
      }
    }
    const low = s.toLowerCase();
    if (low.length === s.length)
      for (const m of [...low.matchAll(COMMON)].reverse()) {
        s = s.slice(0, m.index) + '\u0000' + s.slice(m.index + m[0].length);
        bits += 6;
      }
    cut(/(19|20)\d\d/g, 6);
    // Wörter: Kleinbuchstaben, vorn auch groß
    s = s.replace(/\p{L}\p{Ll}{3,}/gu, (w) => ((bits += w.length * 2.5), '\u0000'));
    const rest = s.replaceAll('\u0000', '');
    const pool =
      (/\p{Ll}/u.test(rest) ? 26 : 0) +
      (/\p{Lu}/u.test(rest) ? 26 : 0) +
      (/\d/.test(rest) ? 10 : 0) +
      (/[^\p{L}\d]/u.test(rest) ? 20 : 0);
    return bits + (pool ? rest.length * Math.log2(pool) : 0);
  }
  // 0 = leer, 1 = schwach, 2 = geht, 3 = stark
  function strength(pw) {
    if (!pw) return 0;
    const b = strengthBits(pw);
    return b < 45 || pw.length < 8 ? 1 : b < 65 ? 2 : 3;
  }
  function showStrength(box, pw) {
    const n = strength(pw);
    box.hidden = !n;
    box.dataset.level = n;
    const text = box.querySelector('.pw-meter-text'),
      msg = !n
        ? ''
        : n === 1
          ? _t('vault.staerke.schwach')
          : n === 2
            ? _t('vault.staerke.mittel')
            : _t('vault.staerke.stark');
    // Nur bei neuer Stufe ändern, sonst liest der Screenreader nach jedem Zeichen vor
    if (text.textContent !== msg) text.textContent = msg;
  }

  // ─── Passwort-Dialog ──────────────────────────────────────────────────
  // opts: { title, hint, confirm (zweites Feld), action }. Liefert das Passwort oder null.
  function askPassword(opts) {
    const o = opts || {};
    let d = document.getElementById('modal-vault-pw');
    if (!d) {
      d = document.createElement('dialog');
      d.id = 'modal-vault-pw';
      d.setAttribute('aria-labelledby', 'vault-pw-title');
      d.innerHTML = `
                <h3 id="vault-pw-title"></h3>
                <form method="dialog" class="dialog-body" id="vault-pw-form">
                    <p class="form-hint" id="vault-pw-hint"></p>
                    <div class="form-group"><label for="vault-pw-1">${_t('vault.tresorVerschluesselungFuer.passwort')}</label><input type="password" id="vault-pw-1" autocomplete="off" maxlength="200" aria-describedby="vault-pw-meter"></div>
                    <div class="pw-meter" id="vault-pw-meter" hidden><div class="pw-meter-bar" aria-hidden="true"><i></i><i></i><i></i></div><p class="form-hint pw-meter-text" role="status"></p></div>
                    <div class="form-group" id="vault-pw-2-wrap"><label for="vault-pw-2">${_t('vault.tresorVerschluesselungFuer.passwortWiederholen')}</label><input type="password" id="vault-pw-2" autocomplete="off" maxlength="200"></div>
                    <p class="form-hint" id="vault-pw-err" role="alert"></p>
                </form>
                <div class="dialog-actions">
                    <button type="button" class="btn btn-secondary" id="vault-pw-bio" hidden><i class="ph ph-fingerprint" aria-hidden="true"></i> ${_t('vault.tresorVerschluesselungFuer.fingerabdruck')}</button>
                    <button type="button" class="btn" id="vault-pw-ok"></button>
                    <button type="button" class="btn btn-secondary" id="vault-pw-cancel">${_t('vault.tresorVerschluesselungFuer.abbrechen')}</button>
                </div>`;
      document.body.appendChild(d);
    }
    const q = (id) => d.querySelector(id);
    q('#vault-pw-title').textContent = o.title || _t('vault.tresorVerschluesselungFuer.passwort');
    q('#vault-pw-hint').textContent = o.hint || '';
    q('#vault-pw-ok').textContent = o.action || 'OK';
    q('#vault-pw-2-wrap').hidden = !o.confirm;
    q('#vault-pw-1').value = '';
    q('#vault-pw-2').value = '';
    q('#vault-pw-err').textContent = '';
    const meter = q('#vault-pw-meter');
    showStrength(meter, '');
    q('#vault-pw-1').oninput = o.confirm ? (e) => showStrength(meter, e.target.value) : null;
    return new Promise((resolve) => {
      let result = null;
      const submit = () => {
        const a = q('#vault-pw-1').value,
          b = q('#vault-pw-2').value;
        if (o.confirm && a.length < 8) {
          q('#vault-pw-err').textContent = _t(
            'vault.tresorVerschluesselungFuer.bitteMindestens8Zeichen',
          );
          return;
        }
        if (!a) {
          q('#vault-pw-err').textContent = _t(
            'vault.tresorVerschluesselungFuer.bitteDasPasswortEingeben',
          );
          return;
        }
        if (o.confirm && a !== b) {
          q('#vault-pw-err').textContent = _t(
            'vault.tresorVerschluesselungFuer.diePasswoerterStimmenNichtUeberein',
          );
          return;
        }
        result = a;
        d.close();
      };
      q('#vault-pw-ok').onclick = submit;
      q('#vault-pw-cancel').onclick = () => d.close();
      const bioBtn = q('#vault-pw-bio');
      bioBtn.hidden = true;
      if (o.bio !== false)
        bioEnabled().then((on) => {
          bioBtn.hidden = !(on && bioPlugin());
        });
      bioBtn.onclick = async () => {
        const pw = await bioPassword();
        if (pw) {
          result = pw;
          d.close();
        }
      };
      q('#vault-pw-form').onsubmit = (e) => {
        e.preventDefault();
        submit();
      };
      d.addEventListener(
        'close',
        () => {
          q('#vault-pw-1').value = '';
          q('#vault-pw-2').value = '';
          resolve(result);
        },
        { once: true },
      );
      d.showModal();
      q('#vault-pw-1').focus();
    });
  }

  window.tripVault = {
    supported,
    hasKey,
    create,
    unlock,
    forget,
    encryptJson,
    decryptJson,
    encryptBytes,
    decryptBytes,
    packDoc,
    unpackDoc,
    buildBackup,
    openBackup,
    isBackup,
    strength,
    askPassword,
    sha256,
    bioAvailable,
    bioEnabled,
    enableBiometric,
    disableBiometric,
    lock,
    isUnlocked: () => !!memKey,
    ensureKeypair,
    canSealSilently,
  };
})();
