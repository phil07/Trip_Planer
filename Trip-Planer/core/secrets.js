// ─── Eigene API-Schlüssel verschlüsselt ablegen ────────────────────────────────
// Schlüssel, die Nutzer selbst eintragen (Google, Mapbox, ältere Dienste), liegen nicht im Klartext in
// localStorage. Ein nicht exportierbarer AES-256-GCM-Schlüssel (CryptoKey, extractable = false) steckt in
// IndexedDB; der Browser gibt seine Rohbytes nie heraus. In localStorage steht nur "enc1:" + Base64(IV ‖ Geheimtext),
// der Name des Eintrags ist als zusätzliche authentifizierte Angabe mit eingebunden (ein Wert lässt sich nicht
// unter anderem Namen weiterverwenden).
//
// Lesen ist synchron aus einem Arbeitsspeicher-Cache, der nach `ready` gefüllt ist (Entschlüsseln ist asynchron).
// Beim Start werden vorhandene Klartext-Werte einmalig umgestellt: verschlüsseln, zur Kontrolle wieder
// entschlüsseln, erst dann überschreiben. Das ist idempotent – ein zweiter Lauf findet nichts mehr zu tun.
// Geht Verschlüsseln nicht (kein IndexedDB/WebCrypto, z. B. privater Modus), bleibt der Wert unverändert im
// Klartext und die Konsole warnt einmal; verloren geht nie etwas.
//
// Grenze: Das schützt vor dem Auslesen des Speichers (Abbild von localStorage, Sicherungen, Inspektion ohne
// Skriptzugriff). Läuft fremder Code in der Seite, kann er den Schlüssel zum Entschlüsseln benutzen.
(function () {
  'use strict';
  const PREFIX = 'enc1:';
  const NAMES = [
    'tp_google_key_user',
    'tp_mapbox_key_user',
    'tp_otm_key_user',
    'tp_geoapify_key_user',
    'tp_yelp_key_user',
    'tp_ta_key',
    'tp_mapillary_token',
  ];
  const DB = 'tp_secrets',
    STORE = 'kv',
    KEY_ID = 'aes-key';
  const cache = new Map();
  const te = new TextEncoder(),
    td = new TextDecoder();
  let keyP = null,
    warned = false;
  const warn = (msg, e) => {
    if (warned) return;
    warned = true;
    console.warn('Schlüsselspeicher:', msg, e && e.message ? e.message : '');
  };

  const b64 = (buf) => {
    let s = '';
    new Uint8Array(buf).forEach((b) => (s += String.fromCharCode(b)));
    return btoa(s);
  };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  function openDb() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  const req = (r) =>
    new Promise((res, rej) => {
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  // Vorhandenen Schlüssel holen; fehlt er und create ist gesetzt, einen neuen anlegen (bei gleichzeitigem Start
  // in zwei Tabs gewinnt der zuerst gespeicherte).
  async function getKey(create) {
    const db = await openDb();
    try {
      let key = await req(db.transaction(STORE).objectStore(STORE).get(KEY_ID));
      if (key || !create) return key || null;
      const fresh = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
        'encrypt',
        'decrypt',
      ]);
      const st = db.transaction(STORE, 'readwrite').objectStore(STORE);
      key = await req(st.get(KEY_ID));
      if (key) return key;
      await req(st.put(fresh, KEY_ID));
      return fresh;
    } finally {
      db.close();
    }
  }
  const keyFor = (create) => {
    if (!create) return getKey(false);
    keyP ||= getKey(true).catch((e) => {
      keyP = null;
      throw e;
    });
    return keyP;
  };

  async function encrypt(name, value) {
    const key = await keyFor(true);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: te.encode(name) },
      key,
      te.encode(value),
    );
    const out = new Uint8Array(12 + ct.byteLength);
    out.set(iv);
    out.set(new Uint8Array(ct), 12);
    return PREFIX + b64(out);
  }
  async function decrypt(name, stored) {
    const key = await keyFor(false);
    if (!key) throw new Error('Schlüssel fehlt');
    const raw = unb64(stored.slice(PREFIX.length));
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: raw.slice(0, 12), additionalData: te.encode(name) },
      key,
      raw.slice(12),
    );
    return td.decode(pt);
  }

  async function load() {
    let ls;
    try {
      ls = localStorage;
      ls.length; // Zugriff prüfen (gesperrter Speicher wirft hier)
    } catch (e) {
      return;
    }
    for (const name of NAMES) {
      let raw;
      try {
        raw = ls.getItem(name);
      } catch (e) {
        continue;
      }
      if (!raw) continue;
      if (raw.startsWith(PREFIX)) {
        try {
          cache.set(name, await decrypt(name, raw));
        } catch (e) {
          // Schlüssel in IndexedDB weg (Website-Daten teilweise gelöscht): Wert unlesbar, neu eintragen
          warn('Wert nicht entschlüsselbar – bitte neu eintragen.', e);
          cache.set(name, '');
        }
        continue;
      }
      // Klartext → einmalig umstellen
      const value = raw.trim();
      cache.set(name, value);
      try {
        const enc = await encrypt(name, value);
        if ((await decrypt(name, enc)) !== value) throw new Error('Kontrolle fehlgeschlagen');
        ls.setItem(name, enc);
      } catch (e) {
        warn('Verschlüsseln nicht möglich – Wert bleibt im Klartext.', e);
      }
    }
  }
  const ready = load().catch((e) => warn('Start fehlgeschlagen.', e));

  window.tpSecrets = {
    PREFIX,
    NAMES,
    ready,
    // Synchron, gültig nach `ready`; vorher ''.
    get: (name) => cache.get(name) || '',
    async set(name, value) {
      const v = String(value || '').trim();
      await ready;
      if (!NAMES.includes(name)) throw new Error('Unbekannter Schlüsselname');
      if (!v) {
        cache.delete(name);
        try {
          localStorage.removeItem(name);
        } catch (e) {
          warn('Speicher gesperrt.', e);
        }
        return;
      }
      cache.set(name, v);
      let stored = v;
      try {
        stored = await encrypt(name, v);
      } catch (e) {
        warn('Verschlüsseln nicht möglich – Wert bleibt im Klartext.', e);
      }
      try {
        localStorage.setItem(name, stored);
      } catch (e) {
        warn('Speicher gesperrt.', e);
      }
    },
    // Beim Zurücksetzen der App: Arbeitsspeicher leeren und den Schlüssel in IndexedDB löschen.
    async wipe() {
      cache.clear();
      keyP = null;
      try {
        await new Promise((res) => {
          const r = indexedDB.deleteDatabase(DB);
          r.onsuccess = r.onerror = r.onblocked = () => res();
        });
      } catch (e) {
        /* nichts zu löschen */
      }
    },
  };
})();
