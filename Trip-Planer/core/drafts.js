// ─── ENTWÜRFE ───────────────────────────────────────────────────────────────
// Schließt jemand ein Fenster, bevor gespeichert ist, steht das Getippte beim nächsten Öffnen wieder da – auch nach
// einem Neustart. Je Reise und Fenster gibt es höchstens einen Entwurf. Er bleibt auf diesem Gerät und gehört nicht
// zu Backup oder Sync.
// drafts.open(fenster, schluessel, { typed, fields, after, extra }) nach dem Vorbelegen der Felder aufrufen:
//   typed  – Felder mit eigenem Text; nur wenn sich davon eines ändert, entsteht ein Entwurf
//   fields – weitere Felder, die mitgemerkt werden
//   after  – nach dem Einsetzen aufrufen (abhängige Anzeige)
//   extra  – { get, set, drop } für Dinge außerhalb der Felder (Tagebuchfotos)
// drafts.done(fenster) beim Speichern oder Löschen, vor dem Schließen.
(() => {
  'use strict';
  const KEY = 'tp_drafts';
  const MAX_AGE = 14 * 864e5;
  const cur = new Map(); // Fenster → offener Vorgang
  const el = (id) => document.getElementById(id);
  const slot = (dlg) => `${localStorage.getItem('tp_active_trip') || 'main'}|${dlg}`;
  function load() {
    try {
      const all = JSON.parse(localStorage.getItem(KEY) || '{}');
      return all && typeof all === 'object' && !Array.isArray(all) ? all : {};
    } catch {
      return {};
    }
  }
  function store(all) {
    try {
      if (Object.keys(all).length) localStorage.setItem(KEY, JSON.stringify(all));
      else localStorage.removeItem(KEY);
    } catch (e) {
      window.softErr?.(e, 'Entwurf');
    }
  }
  const read = (ids) =>
    Object.fromEntries(
      ids
        .map(el)
        .filter(Boolean)
        .map((x) => [x.id, x.type === 'checkbox' ? x.checked : x.value]),
    );
  function write(vals) {
    for (const [id, v] of Object.entries(vals || {})) {
      const x = el(id);
      if (!x) continue;
      if (x.type === 'checkbox') x.checked = !!v;
      else x.value = String(v ?? '');
    }
  }
  const extraKey = (x) => JSON.stringify(x ?? null);
  function forget(dlg, dropExtra) {
    const all = load(),
      old = all[slot(dlg)];
    if (!old) return;
    delete all[slot(dlg)];
    store(all);
    if (dropExtra && old.extra) cur.get(dlg)?.extra?.drop?.(old.extra);
  }
  // Stand festhalten; liefert true, wenn ein Entwurf gespeichert ist
  function keep(dlg) {
    const c = cur.get(dlg);
    if (!c) return false;
    const vals = read(c.ids),
      extra = c.extra?.get?.() ?? null;
    const changed =
      c.typed.some((id) => vals[id] !== c.base[id]) || extraKey(extra) !== c.baseExtra;
    if (!changed) {
      if (load()[slot(dlg)]?.key === c.key) forget(dlg, true);
      return false;
    }
    const all = load(),
      old = all[slot(dlg)];
    if (old && old.key !== c.key && old.extra) c.extra?.drop?.(old.extra);
    all[slot(dlg)] = { key: c.key, t: Date.now(), vals, extra };
    store(all);
    return true;
  }
  function note(dlg, show) {
    const body = el(dlg)?.querySelector('.dialog-body');
    body?.querySelector('.draft-note')?.remove();
    if (!body || !show) return;
    const n = document.createElement('div');
    n.className = 'draft-note';
    n.setAttribute('role', 'status');
    const s = document.createElement('span'),
      b = document.createElement('button');
    s.textContent = _t('drafts.hinweis');
    b.type = 'button';
    b.className = 'link-btn';
    b.textContent = _t('drafts.verwerfen');
    b.addEventListener('click', () => {
      const c = cur.get(dlg);
      if (!c) return;
      forget(dlg, true);
      write(c.base);
      c.extra?.set?.(JSON.parse(c.baseExtra));
      c.after?.();
      n.remove();
      el(c.typed[0])?.focus();
    });
    n.append(s, b);
    // Unter das Textfeld, nicht an den Anfang: Dort läge beim Öffnen der Fokus auf „Verwerfen“
    const group = el(cur.get(dlg).typed[0])?.closest('.form-group');
    group ? group.after(n) : body.append(n);
  }
  function open(dlg, key, { typed, fields = [], after, extra } = {}) {
    const ids = [...typed, ...fields];
    const c = { key: String(key ?? ''), typed, ids, after, extra, base: read(ids) };
    c.baseExtra = extraKey(extra?.get?.());
    cur.set(dlg, c);
    const d = load()[slot(dlg)];
    if (d && !(Date.now() - d.t < MAX_AGE)) forget(dlg, true);
    const hit = d && Date.now() - d.t < MAX_AGE && d.key === c.key;
    if (hit) {
      write(d.vals);
      if (d.extra) extra?.set?.(d.extra);
      after?.();
    }
    note(dlg, hit);
  }
  function done(dlg) {
    forget(dlg, false);
    cur.delete(dlg);
  }
  function closing(dlg) {
    if (!cur.has(dlg.id)) return;
    keep(dlg.id);
    cur.delete(dlg.id);
  }
  // Vor dem Schließen festhalten: Das Ereignis „close“ kommt erst danach, bis dahin könnte das Fenster schon wieder
  // offen und neu befüllt sein. Escape und die Zurück-Geste schließen ohne close(), dafür „cancel“ und „close“ (Fangphase,
  // also vor den eigenen Aufräumern der Fenster).
  if (typeof HTMLDialogElement !== 'undefined') {
    const close = HTMLDialogElement.prototype.close;
    HTMLDialogElement.prototype.close = function () {
      if (this.open) closing(this);
      return close.apply(this, arguments);
    };
  }
  document.addEventListener('cancel', (e) => closing(e.target), true);
  document.addEventListener('close', (e) => !e.target.open && closing(e.target), true);
  // Beendet Android die App im Hintergrund, wäre das Getippte sonst weg
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') cur.forEach((_, id) => keep(id));
  });
  window.addEventListener('pagehide', () => cur.forEach((_, id) => keep(id)));

  window.drafts = { open, done, kept: (dlg) => !!load()[slot(dlg)] };
})();
