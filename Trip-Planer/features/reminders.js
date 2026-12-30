// ─── ERINNERUNGEN VOR STATIONSWECHSELN ──────────────────────────────────────
// Rein lokal, ohne Server: Beim Öffnen/Wieder-Sichtbarwerden der App wird geprüft,
// ob heute ein Check-out ansteht oder morgen ein Stationswechsel ist. Dann erscheint
// ein Banner auf der Startseite und – falls erlaubt – eine Benachrichtigung
// (max. einmal pro Ereignis, Merker in localStorage + IndexedDB).
// Zusätzlich: Periodic Background Sync (nur wo unterstützt, praktisch Chrome/Android
// mit installierter PWA) – der Service Worker (features/reminders-sw.js) liest dafür
// den vorberechneten Zeitplan aus IndexedDB, weil er keinen Zugriff auf localStorage hat.
// iOS/Safari kennt kein Periodic Sync: dort gibt es Hintergrund-Erinnerungen nur per
// echtem Server-Push (worker/ – noch nicht deployt, s. docs/push-setup.md).
(function () {
  'use strict';
  const SETTINGS_KEY = 'tp_reminders'; // { eveOn, eve, dayOn, todoOn, goOn } – Geräte-Einstellung, nicht im Backup
  const STATE_KEY = 'tp_reminders_state'; // { sent: {key: ts}, hidden: {key: ts} }
  const SYNC_TAG = 'trip-planer-reminders';
  const DB_NAME = 'jp26-reminders',
    DB_STORE = 'kv';
  const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
  const KEEP_MS = 45 * 864e5; // Merker nach 45 Tagen aufräumen
  const DAY_FROM = '06:00';

  const validHHMM = (v) => typeof v === 'string' && HHMM.test(v);
  // Je Art ein Schalter. Ältere Einstellung { on: false } schaltet alle aus.
  function loadSettings() {
    const s = readJsonKey(SETTINGS_KEY, isObj, {});
    const def = s.on !== false;
    const flag = (k) => (typeof s[k] === 'boolean' ? s[k] : def);
    const o = {
      eveOn: flag('eveOn'),
      dayOn: flag('dayOn'),
      todoOn: flag('todoOn'),
      goOn: flag('goOn'),
      eve: validHHMM(s.eve) ? s.eve : '19:00',
    };
    o.on = o.eveOn || o.dayOn || o.todoOn || o.goOn;
    return o;
  }
  function saveSettings(o) {
    writeJson(SETTINGS_KEY, {
      eveOn: !!o.eveOn,
      dayOn: !!o.dayOn,
      todoOn: !!o.todoOn,
      goOn: !!o.goOn,
      eve: o.eve,
    });
  }
  function cleanMap(m) {
    const out = {},
      min = Date.now() - KEEP_MS;
    if (isObj(m))
      Object.keys(m)
        .slice(0, 500)
        .forEach((k) => {
          const t = Number(m[k]);
          if (k.length <= 200 && Number.isFinite(t) && t > min) out[k] = t;
        });
    return out;
  }
  function loadState() {
    const s = readJsonKey(STATE_KEY, isObj, {});
    return { sent: cleanMap(s.sent), hidden: cleanMap(s.hidden) };
  }
  const saveState = (st) => writeJson(STATE_KEY, st);

  const at = atTime; // Lokale Uhrzeit "HH:MM" an einem ISO-Tag → ms (app.js)
  function shiftDay(iso, n) {
    const d = parseISODate(iso);
    d.setDate(d.getDate() + n);
    return localISO(d);
  }
  const endOfDay = (iso) => at(iso, '23:59') + 59999;

  // Alle Erinnerungs-Ereignisse der Reise. Pro Ereignis:
  //   key  – stabil (Art + Datum + Station), damit jedes Ereignis nur einmal benachrichtigt
  //   text – Banner-/Benachrichtigungstext
  //   showFrom/showTo – Zeitraum für das Banner
  //   notifyFrom/notifyTo – Zeitraum für die Benachrichtigung
  // ToDos mit Fälligkeit: Erinnerung, sobald sie weniger als 24 Stunden entfernt ist (solange offen).
  // Ohne Uhrzeit gilt das Ende des Tages. Fällt der Beginn in die Nacht (22–7 Uhr), wird um 7 Uhr erinnert.
  function todoEvents() {
    const out = [];
    const items = window.todos?.load?.() || [];
    for (const t of items) {
      if (t.done || !t.due) continue;
      const deadline = validHHMM(t.dueTime) ? at(t.due, t.dueTime) : endOfDay(t.due);
      let from = deadline - 864e5;
      const fd = new Date(from),
        h = fd.getHours();
      if (h >= 22 || h < 7) {
        const seven = new Date(fd);
        if (h >= 22) seven.setDate(seven.getDate() + 1);
        seven.setHours(7, 0, 0, 0);
        if (seven.getTime() < deadline) from = seven.getTime();
      }
      // „heute“/„morgen“ vom Zeitpunkt der Erinnerung aus (sie kann Stunden nach dem Planen kommen)
      const remDay = localISO(new Date(from));
      const when =
        t.due === remDay
          ? _t('reminders.misc.heute')
          : t.due === shiftDay(remDay, 1)
            ? _t('reminders.misc.morgen')
            : fmtDate(t.due);
      const hasTime = validHHMM(t.dueTime);
      out.push({
        key: `todo|${t.id}|${t.due}|${t.dueTime || ''}`,
        kind: 'todo',
        icon: 'check-square',
        text: _t('reminders.erinnerungenVorStationswechseln.todoFaelligWhenPT', {
          when,
          p: hasTime ? _t('reminders.misc.umZeit', { time: t.dueTime }) : '',
          t: t.t,
        }),
        showFrom: from,
        showTo: deadline,
        notifyFrom: from,
        notifyTo: deadline,
      });
      // Mit Uhrzeit: zweite Erinnerung genau zur Fälligkeit; danach bleibt der Hinweis als „überfällig“ stehen
      if (hasTime)
        out.push({
          key: `todonow|${t.id}|${t.due}|${t.dueTime}`,
          kind: 'todo',
          icon: 'alarm',
          text: _t('reminders.erinnerungenVorStationswechseln.todoJetztFaelligT', { t: t.t }),
          showFrom: deadline,
          showTo: deadline + 7 * 864e5,
          notifyFrom: deadline,
          notifyTo: deadline + 12 * 36e5,
        });
    }
    return out;
  }
  function buildEvents(settings) {
    const on = {
      todo: settings.todoOn,
      day: settings.dayOn,
      eve: settings.eveOn,
      go: settings.goOn,
    };
    return buildAllEvents(settings).filter((e) => on[e.kind]);
  }
  function buildAllEvents(settings) {
    const evs = [...todoEvents(), ...(window.leave?.events() || [])]; // Aufbruch: features/leave.js
    if (!Array.isArray(places) || !places.length || !computedData.length) return evs;
    const coText = (co) =>
      validHHMM(co)
        ? _t('reminders.erinnerungenVorStationswechseln.checkOutBisCo', { co })
        : _t('reminders.erinnerungenVorStationswechseln.checkOutNichtVergessen');
    const first = computedData[0];
    if (first) {
      const day = shiftDay(first.isoStart, -1),
        name = clean(String(places[0].name));
      evs.push({
        key: `start|${first.isoStart}|${name}`,
        kind: 'eve',
        icon: 'airplane-takeoff',
        text: _t('reminders.misc.morgenLosNach', { name }),
        showFrom: at(day, '00:00'),
        showTo: endOfDay(day),
        notifyFrom: at(day, settings.eve),
        notifyTo: endOfDay(day),
      });
    }
    places.forEach((p, i) => {
      const cd = computedData[i];
      if (!cd || clampNights(p.nights) < 1) return; // Durchreise ohne Übernachtung → kein Check-out
      const name = clean(String(p.name));
      const next = places.slice(i + 1).find((x) => String(x.name ?? '').trim());
      const nextName = next ? clean(String(next.name)) : '';
      const co = validHHMM(p.checkout) ? p.checkout : '';
      const eveDay = shiftDay(cd.isoEnd, -1),
        dayEnd = at(cd.isoEnd, co || DEFAULT_CHECKOUT);
      const where = nextName
        ? _t('reminders.misc.nachName', { name: nextName })
        : _t('reminders.erinnerungenVorStationswechseln.nachHauseRueckreiseAbName', { name });
      evs.push({
        key: `eve|${cd.isoEnd}|${name}`,
        kind: 'eve',
        icon: 'suitcase-rolling',
        text: _t('reminders.misc.morgenGehts', { where, co: coText(co) }),
        showFrom: at(eveDay, '00:00'),
        showTo: endOfDay(eveDay),
        notifyFrom: at(eveDay, settings.eve),
        notifyTo: endOfDay(eveDay),
      });
      evs.push({
        key: `day|${cd.isoEnd}|${name}`,
        kind: 'day',
        icon: 'door-open',
        text: _t('reminders.misc.heuteGehts', { where, co: coText(co) }),
        showFrom: at(cd.isoEnd, '00:00'),
        showTo: dayEnd,
        notifyFrom: Math.min(at(cd.isoEnd, DAY_FROM), dayEnd - 30 * 60000),
        notifyTo: dayEnd,
      });
    });
    // Ausreise mit Einkäufen zur Steuererstattung: Zoll kommt vor dem Check-in (features/taxfree.js)
    const tf = window.taxfree?.reminder();
    if (tf) {
      const eve = shiftDay(tf.day, -1);
      evs.push({
        key: `taxeve|${tf.day}`,
        kind: 'eve',
        icon: 'receipt',
        text: _t(tf.n === 1 ? 'taxfree.erinnerungVortagEiner' : 'taxfree.erinnerungVortag', {
          n: tf.n,
        }),
        showFrom: at(eve, '00:00'),
        showTo: endOfDay(eve),
        notifyFrom: at(eve, settings.eve),
        notifyTo: endOfDay(eve),
      });
      evs.push({
        key: `taxday|${tf.day}`,
        kind: 'day',
        icon: 'receipt',
        text: _t(tf.japan ? 'taxfree.erinnerungTag' : 'taxfree.erinnerungTagWelt'),
        showFrom: at(tf.day, '00:00'),
        showTo: endOfDay(tf.day),
        notifyFrom: at(tf.day, DAY_FROM),
        notifyTo: endOfDay(tf.day),
      });
    }
    return evs;
  }

  // ─── IndexedDB (gemeinsam mit dem Service Worker) ──────────────────────
  function idb() {
    return new Promise((res, rej) => {
      if (!('indexedDB' in self)) return rej(new Error('no idb'));
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(DB_STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async function idbGet(key) {
    const db = await idb();
    return new Promise((res) => {
      const q = db.transaction(DB_STORE).objectStore(DB_STORE).get(key);
      q.onsuccess = () => {
        res(q.result);
        db.close();
      };
      q.onerror = () => {
        res(undefined);
        db.close();
      };
    });
  }
  async function idbPut(key, val) {
    const db = await idb();
    return new Promise((res) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(val, key);
      tx.oncomplete = () => {
        res(true);
        db.close();
      };
      tx.onerror = tx.onabort = () => {
        res(false);
        db.close();
      };
    });
  }
  // Merker des Service Workers (im Hintergrund schon benachrichtigt) übernehmen
  async function mergeSwSent(st) {
    try {
      const swSent = cleanMap(await idbGet('sent'));
      Object.assign(st.sent, swSent);
    } catch (e) {
      /* kein IDB (z. B. privates Fenster) → nur localStorage */
    }
    return st;
  }

  // Zeitplan für den Service Worker ablegen (nur Ereignisse, die noch in der Zukunft liegen)
  // In der Android-App: Erinnerungen als lokale Benachrichtigungen fest einplanen, damit sie auch
  // kommen, wenn die App geschlossen ist. Vorherige Einträge werden vorher gelöscht (IDs 1–60).
  const NATIVE = () =>
    !!(
      window.Capacitor &&
      window.Capacitor.isNativePlatform &&
      window.Capacitor.isNativePlatform()
    );
  const NATIVE_MAX = 60;
  let nativeT = null;
  function scheduleNative() {
    clearTimeout(nativeT);
    nativeT = setTimeout(async () => {
      const s = loadSettings(),
        now = Date.now(),
        st = loadState();
      // Schon ausgelöste Erinnerungen (geplanter Zeitpunkt liegt in der Vergangenheit) nicht neu planen –
      // sonst käme bei jedem Öffnen der App dieselbe Benachrichtigung erneut.
      const events = s.on
        ? buildEvents(s)
            .filter((e) => e.notifyTo > now && !(st.sent[e.key] && st.sent[e.key] <= now))
            .sort((a, b) => a.notifyFrom - b.notifyFrom) // bei vielen zählen die nächsten
            .slice(0, NATIVE_MAX)
        : [];
      try {
        const ids = Array.from({ length: NATIVE_MAX }, (_, i) => ({ id: i + 1 }));
        await window.Capacitor.nativePromise('LocalNotifications', 'cancel', {
          notifications: ids,
        });
        const notifications = events.map((e, i) => ({
          id: i + 1,
          title: _t('reminders.erinnerungenVorStationswechseln.tripPlanerErinnerung'),
          body: e.text,
          // allowWhileIdle: auch im Energiesparmodus (Doze) pünktlich, nicht erst beim nächsten Aufwachen
          schedule: {
            at: new Date(Math.max(e.notifyFrom, now + 5000)).toISOString(),
            allowWhileIdle: true,
          },
        }));
        if (notifications.length)
          await window.Capacitor.nativePromise('LocalNotifications', 'schedule', { notifications });
        events.forEach((e, i) => {
          st.sent[e.key] = new Date(notifications[i].schedule.at).getTime();
        });
        if (events.length) saveState(st);
      } catch (e) {
        console.warn('Erinnerungen (App):', e);
      }
    }, 300);
  }
  let syncT = null;
  function scheduleSync() {
    if (NATIVE()) return scheduleNative();
    clearTimeout(syncT);
    syncT = setTimeout(async () => {
      const s = loadSettings(),
        now = Date.now();
      const events = s.on
        ? buildEvents(s)
            .filter((e) => e.notifyTo > now)
            .slice(0, 200)
            .map((e) => ({ key: e.key, body: e.text, from: e.notifyFrom, to: e.notifyTo }))
        : [];
      try {
        await idbPut('schedule', {
          on: s.on,
          title: _t('reminders.erinnerungenVorStationswechseln.tripPlanerErinnerung'),
          events,
          updated: now,
        });
      } catch (e) {
        window.softErr?.(e);
      }
    }, 300);
  }

  // ─── Benachrichtigung ──────────────────────────────────────────────────
  const notifySupported = () => NATIVE() || 'Notification' in window;
  const notifyGranted = () =>
    NATIVE() || (notifySupported() && Notification.permission === 'granted');
  async function showNote(ev) {
    const title = _t('reminders.erinnerungenVorStationswechseln.tripPlanerErinnerung');
    const opts = {
      body: ev.text,
      tag: 'trip-planer-rem-' + ev.key.slice(0, 60),
      icon: './icons/icon-192-v2.png',
      badge: './icons/icon-192-v2.png',
      data: { url: './' },
    };
    try {
      const reg =
        'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
      if (reg && reg.showNotification) {
        await reg.showNotification(title, opts);
        return true;
      }
    } catch (e) {
      console.warn('Erinnerung (SW) fehlgeschlagen:', e);
    }
    // Ohne Service Worker (z. B. Desktop-Browser-Tab): klassische Notification;
    // Android-Chrome wirft hier einen TypeError – dann bleibt es beim Banner.
    try {
      new Notification(title, opts);
      return true;
    } catch (e) {
      return false;
    }
  }

  let checking = false;
  async function check() {
    render();
    if (NATIVE()) return; // in der App übernimmt der geplante Alarm (scheduleNative)
    const s = loadSettings();
    if (!s.on || !notifyGranted() || checking) return;
    checking = true;
    try {
      const now = Date.now();
      const due = buildEvents(s).filter((e) => now >= e.notifyFrom && now <= e.notifyTo);
      if (!due.length) return;
      const st = await mergeSwSent(loadState());
      let changed = false;
      for (const ev of due) {
        if (st.sent[ev.key]) continue;
        if (await showNote(ev)) {
          st.sent[ev.key] = now;
          changed = true;
        }
      }
      if (changed) {
        saveState(st);
        try {
          const db = cleanMap(await idbGet('sent'));
          Object.assign(db, st.sent);
          await idbPut('sent', db);
        } catch (e) {
          window.softErr?.(e);
        }
      }
    } finally {
      checking = false;
    }
  }

  // ─── Periodic Background Sync (Feature-Detect) ─────────────────────────
  // Status: 'active' | 'unsupported' | 'denied' (nicht installiert / nicht erlaubt) | 'off'
  async function updatePeriodicSync() {
    const s = loadSettings();
    try {
      if (!('serviceWorker' in navigator)) return 'unsupported';
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg || !('periodicSync' in reg)) return 'unsupported';
      if (!s.on || !notifyGranted()) {
        await reg.periodicSync.unregister(SYNC_TAG).catch(() => {});
        return 'off';
      }
      let state = 'granted';
      try {
        state = (await navigator.permissions.query({ name: 'periodic-background-sync' })).state;
      } catch (e) {
        window.softErr?.(e);
      }
      if (state !== 'granted') return 'denied';
      // Browser entscheidet selbst, wie oft er tatsächlich weckt (oft nur 1–2× täglich).
      await reg.periodicSync.register(SYNC_TAG, { minInterval: 60 * 60 * 1000 });
      return 'active';
    } catch (e) {
      console.warn('periodicSync (Erinnerungen):', e);
      return 'denied';
    }
  }

  // ─── Banner auf der Startseite ─────────────────────────────────────────
  function render() {
    scheduleSync();
    const intro = document.querySelector('#view-home .home-intro');
    if (!intro) return;
    let box = document.getElementById('homeReminder');
    const s = loadSettings(),
      st = loadState(),
      now = Date.now();
    const active = s.on
      ? buildEvents(s).filter((e) => now >= e.showFrom && now <= e.showTo && !st.hidden[e.key])
      : [];
    if (!active.length) {
      box?.remove();
      return;
    }
    if (!box) {
      box = document.createElement('div');
      box.id = 'homeReminder';
      box.className = 'rem-banner-list';
      box.setAttribute('role', 'status');
      intro.appendChild(box);
    }
    box.innerHTML = active
      .map(
        (
          e,
        ) => `<div class="rem-banner rem-banner--${e.kind === 'day' || e.kind === 'todo' ? 'day' : 'eve'}"${e.kind === 'todo' ? ' data-todo="1"' : ''}>
            <span class="rem-ico">${ico(e.icon, e.kind === 'todo' ? '☑️' : e.kind === 'day' ? '🧳' : '🔔')}</span>
            <span class="rem-text">${esc(e.text)}</span>
            <button type="button" class="rem-close" data-key="${esc(e.key)}" aria-label="${_t('reminders.erinnerungenVorStationswechseln.erinnerungAusblenden')}">${ico('x', '✕')}</button>
        </div>`,
      )
      .join('');
    box.querySelectorAll('.rem-banner[data-todo] .rem-text').forEach((t) => {
      t.setAttribute('role', 'link');
      t.tabIndex = 0;
      t.style.cursor = 'pointer';
      const go = () => switchView('view-todos', 'ToDos');
      t.addEventListener('click', go);
      t.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') go();
      });
    });
    box.querySelectorAll('.rem-close').forEach((b) =>
      b.addEventListener('click', () => {
        const st2 = loadState();
        st2.hidden[b.dataset.key] = Date.now();
        saveState(st2);
        haptic();
        render();
      }),
    );
  }

  // ─── Einstellungen (nur unter Einstellungen → Benachrichtigungen) ──────
  function permText() {
    if (NATIVE())
      return _t(
        'reminders.erinnerungenVorStationswechseln.benachrichtigungenKommenAlsAppMitteilung',
      );
    if (!notifySupported())
      return _t(
        'reminders.erinnerungenVorStationswechseln.benachrichtigungenWerdenInDiesemBrowser',
      );
    if (Notification.permission === 'granted') return _t('reminders.misc.erlaubt');
    if (Notification.permission === 'denied') return _t('rest.blockiert');
    return _t('reminders.erinnerungenVorStationswechseln.benachrichtigungenSindNochNichtErlaubt');
  }
  const BG_TEXT = {
    active: 'reminders.erinnerungenVorStationswechseln.hintergrundPruefungAktivDerBrowser',
    unsupported: 'reminders.erinnerungenVorStationswechseln.keineHintergrundPruefungAufDiesem',
    denied: 'reminders.erinnerungenVorStationswechseln.hintergrundPruefungNichtVerfuegbarApp',
    off: '',
  };
  function renderSettings() {
    const box = document.getElementById('notifySettings');
    if (!box) return;
    const s = loadSettings();
    const rows = (typeof places !== 'undefined' ? places : [])
      .map((p, i) => ({ p, i, cd: computedData[i] }))
      .filter((r) => r.cd && clampNights(r.p.nights) >= 1);
    const sw = (id, on, title, sub, icon, extra = '') =>
      `<label class="set-row set-switch-row rem-switch" for="${id}"><span class="set-ic">${ico(icon, '')}</span><span class="set-t">${title}<small>${sub}</small></span>${extra}<input type="checkbox" class="set-sw" id="${id}" ${on ? 'checked' : ''}></label>`;
    box.innerHTML = `
            ${sw('rem-eve-on', s.eveOn, _t('reminders.misc.vorStationswechsel'), _t('reminders.misc.amVorabend'), 'train')}
            <label class="set-row rem-time-row" for="rem-eve"${s.eveOn ? '' : ' hidden'}><span class="set-ic">${ico('alarm', '')}</span><span class="set-t">${_t('reminders.erinnerungenVorStationswechseln.uhrzeitAmVorabend')}</span><input type="time" class="set-time" id="rem-eve" step="60" value="${esc(s.eve)}"></label>
            ${sw('rem-day-on', s.dayOn, _t('reminders.erinnerungenVorStationswechseln.checkOutAmAbreisetag'), _t('reminders.erinnerungenVorStationswechseln.morgensSpaetestens30MinutenVorher'), 'door-open')}
            ${sw('rem-todo-on', s.todoOn, _t('reminders.erinnerungenVorStationswechseln.faelligeTodos'), _t('reminders.erinnerungenVorStationswechseln.x24StundenVorherUndZur'), 'check-square')}
            ${sw('rem-go-on', s.goOn, _t('leave.schalter'), _t('leave.schalterHinweis'), 'person-simple-walk')}
            <button type="button" class="set-row" data-expand="set-p-checkout" aria-expanded="false" aria-controls="set-p-checkout"${rows.length ? '' : ' hidden'}><span class="set-ic">${ico('clock', '')}</span><span class="set-t">${_t('reminders.erinnerungenVorStationswechseln.checkOutZeitenProStation')}<small>${_t('reminders.erinnerungenVorStationswechseln.ohneAngabeGiltDefaultCheckout', { DEFAULT_CHECKOUT })}</small></span>${ico('caret-right', '').replace('class="ph ', 'class="set-chev ph ')}</button>
            <div class="set-panel rem-checkouts" id="set-p-checkout"${rows.length ? '' : ' hidden'}><div><div class="set-pin">
                <p class="settings-hint">${_t('reminders.erinnerungenVorStationswechseln.abDemCheckOutZeigt')}</p>
                ${rows
                  .map(
                    ({ p, i, cd }) => `<div class="form-group rem-place">
                    <label for="rem-co-${i}">${esc(clean(String(p.name)))} <span class="rem-date">· ${esc(fmtDate(cd.isoEnd))}</span></label>
                    <input type="time" id="rem-co-${i}" data-id="${esc(String(p.id))}" step="60" value="${validHHMM(p.checkout) ? p.checkout : ''}" placeholder="${DEFAULT_CHECKOUT}">
                </div>`,
                  )
                  .join('')}
            </div></div></div>
            <div class="set-pin rem-perm"><p class="settings-hint" id="rem-perm-text"></p>
            <button type="button" class="set-btn rem-perm-btn" id="rem-perm-btn" hidden>${ico('bell-ringing', '🔔')} ${_t('reminders.erinnerungenVorStationswechseln.benachrichtigungenErlauben')}</button>
            <p class="settings-hint" id="rem-bg-text"></p></div>`;
    const save = () => {
      const cur = loadSettings();
      const eve = box.querySelector('#rem-eve').value.trim();
      const next = {
        eveOn: box.querySelector('#rem-eve-on').checked,
        dayOn: box.querySelector('#rem-day-on').checked,
        todoOn: box.querySelector('#rem-todo-on').checked,
        goOn: box.querySelector('#rem-go-on').checked,
        eve: validHHMM(eve) ? eve : cur.eve,
      };
      box.querySelector('.rem-time-row').hidden = !next.eveOn;
      saveSettings(next);
      render();
      updatePeriodicSync().then(syncPermUi);
      check();
    };
    box.querySelectorAll('#rem-eve-on, #rem-day-on, #rem-todo-on, #rem-go-on').forEach((i) =>
      i.addEventListener('change', () => {
        haptic();
        save();
      }),
    );
    box.querySelector('#rem-eve').addEventListener('change', save);
    box.querySelectorAll('.rem-place input').forEach((inp) =>
      inp.addEventListener('change', () => {
        const v = inp.value.trim();
        if (v && !validHHMM(v)) {
          showToast(_t('reminders.erinnerungenVorStationswechseln.checkOutZeitBitteAls'));
          return;
        }
        const p = places.find((x) => String(x.id) === inp.dataset.id);
        if (p && (p.checkout || '') !== v) {
          p.checkout = v;
          saveData();
        }
      }),
    );
    // Erlaubnis ausschließlich auf Knopfdruck anfragen
    box.querySelector('#rem-perm-btn').addEventListener('click', async () => {
      if (!notifySupported()) return;
      try {
        await Notification.requestPermission();
      } catch (e) {
        window.softErr?.(e);
      }
      await syncPermUi();
      if (notifyGranted()) {
        showToast(
          _t('reminders.erinnerungenVorStationswechseln.erinnerungenPerBenachrichtigungAktiv'),
        );
        check();
      } else if (Notification.permission === 'denied')
        showToast(
          _t(
            'reminders.erinnerungenVorStationswechseln.benachrichtigungenBlockiertInDenEinstellungen',
          ),
        );
    });
    syncPermUi();
  }
  async function syncPermUi() {
    const box = document.getElementById('notifySettings');
    if (!box || !box.querySelector('#rem-perm-text')) return;
    box.querySelector('#rem-perm-text').textContent = permText();
    box.querySelector('#rem-perm-btn').hidden =
      NATIVE() || !notifySupported() || Notification.permission !== 'default';
    const bgKey = NATIVE() ? '' : BG_TEXT[await updatePeriodicSync()];
    box.querySelector('#rem-bg-text').textContent = bgKey ? _t(bgKey) : '';
  }
  // Früher ein eigener Dialog – jetzt führt jeder Aufruf zu den Einstellungen.
  function openSettings() {
    if (typeof switchView === 'function') switchView('view-settings', 'Einstellungen');
    setTimeout(
      () =>
        document
          .getElementById('set-notify')
          ?.scrollIntoView({ block: 'start', behavior: 'smooth' }),
      80,
    );
  }

  window.reminders = {
    render,
    check,
    open: openSettings,
    renderSettings,
    buildEvents: () => buildEvents(loadSettings()),
  };

  document.addEventListener('DOMContentLoaded', () => {
    check();
    updatePeriodicSync();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
  // Läuft die App sichtbar über die Vorabend-Uhrzeit hinweg, trotzdem erinnern.
  setInterval(
    () => {
      if (document.visibilityState === 'visible') check();
    },
    5 * 60 * 1000,
  );
})();
