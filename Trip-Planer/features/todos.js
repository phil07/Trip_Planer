// ─── TODOS ──────────────────────────────────────────────────────────────────
// Einfache Aufgabenliste für die Reise: hinzufügen, bearbeiten (Text, Fälligkeit, Notiz),
// abhaken und entfernen. Gespeichert in tp_todos { v: 1, items: [{id, t, due, note, done, doneAt}] },
// Teil von Backup, Teilen und Cloud-Sync (EXPORT_KEYS in app.js).
// Nutzt die globalen Helfer aus app.js: esc, isObj, readJsonKey, writeJson, showToast,
// showUndoToast, haptic.
(function () {
  'use strict';
  // Texte aus i18n/<sprache>.json (Abschnitt todos), siehe core/i18n.js
  const tr = (k, p) => t(`todos.${k}`, p);
  const KEY = 'tp_todos';
  const MAX = 300,
    TEXT_MAX = 120,
    NOTE_MAX = 500;
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/,
    TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  const icon = (name, fb) => `<i class="ph ph-${name}" data-fb="${fb}" aria-hidden="true"></i>`;
  const uid = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const clean = (s, max) =>
    typeof s === 'string'
      ? s
          .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
          .replace(/[ \t]+/g, ' ')
          .trim()
          .slice(0, max)
      : '';
  const oneLine = (s, max) => clean(s, max).replace(/\s+/g, ' ');
  let showDone = false,
    editId = null;

  function load() {
    let raw = {};
    try {
      raw = readJsonKey(KEY, isObj, {});
    } catch (e) {
      window.softErr?.(e);
    }
    const seen = new Set();
    return (Array.isArray(raw.items) ? raw.items : [])
      .filter(isObj)
      .map((x) => ({
        id: typeof x.id === 'string' ? x.id.slice(0, 40) : '',
        t: oneLine(x.t, TEXT_MAX),
        due: typeof x.due === 'string' && DATE_RE.test(x.due) ? x.due : '',
        dueTime:
          typeof x.dueTime === 'string' && TIME_RE.test(x.dueTime) && DATE_RE.test(x.due || '')
            ? x.dueTime
            : '',
        note: clean(x.note, NOTE_MAX),
        done: !!x.done,
        doneAt: Number.isFinite(x.doneAt) ? x.doneAt : 0,
      }))
      .filter((x) => x.id && x.t && !seen.has(x.id) && seen.add(x.id))
      .slice(0, MAX);
  }
  function save(items) {
    const ok = writeJson(KEY, { v: 1, items }); // meldet volle Speicher selbst
    // Erinnerungen (Banner, Benachrichtigungen) neu planen: Fälligkeit/Erledigt kann sich geändert haben
    try {
      window.reminders?.render();
    } catch (e) {
      window.softErr?.(e);
    }
    return ok;
  }

  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  function dueLabel(due) {
    if (!due) return '';
    const t = today();
    const days = Math.round((new Date(due + 'T12:00') - new Date(t + 'T12:00')) / 864e5);
    if (days === 0) return tr('today');
    if (days === 1) return tr('tomorrow');
    if (days === -1) return tr('yesterday');
    return parseISODate(due).toLocaleDateString(uiLocale(), {
      day: '2-digit',
      month: '2-digit',
      ...(due.slice(0, 4) !== t.slice(0, 4) && { year: '2-digit' }),
    });
  }
  const nowHHMM = () => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  // Offene: überfällige und fällige zuerst (nach Datum), ohne Datum am Ende in Eingabe-Reihenfolge.
  const dueKey = (x) => (x.due ? x.due + ' ' + (x.dueTime || '23:59') : '9999');
  const byDue = (a, b) => (dueKey(a) < dueKey(b) ? -1 : dueKey(a) > dueKey(b) ? 1 : 0);

  function row(x) {
    const t = today();
    const overdue =
      !x.done && x.due && (x.due < t || (x.due === t && x.dueTime && x.dueTime < nowHHMM()));
    const dueTxt = dueLabel(x.due) + (x.dueTime ? ` ${x.dueTime}` : '');
    return `<div class="todo-item${x.done ? ' done' : ''}" data-id="${esc(x.id)}">
            <label class="todo-check"><input type="checkbox" data-todo-toggle="${esc(x.id)}" ${x.done ? 'checked' : ''} aria-label="${esc(tr(x.done ? 'reopenLabel' : 'checkLabel', { task: x.t }))}"></label>
            <button type="button" class="todo-main" data-todo-edit="${esc(x.id)}" aria-label="${esc(tr('editLabel', { task: x.t }))}">
                <span class="todo-text">${esc(x.t)}</span>
                ${dueTxt || x.note ? `<span class="todo-meta">${dueTxt ? `<span class="todo-due${!x.done ? ' open' : ''}${overdue ? ' overdue' : ''}">${icon('calendar-blank', '📅')} ${esc(tr(overdue ? 'overdue' : 'dueBy', { due: getLanguage() === 'en' ? dueTxt.replace(/^(Today|Tomorrow|Yesterday)/, (s) => s.toLowerCase()) : dueTxt }))}</span>` : ''}${x.note ? `<span class="todo-note">${icon('note-pencil', '')} ${esc(x.note.split('\n')[0])}</span>` : ''}</span>` : ''}
            </button>
            <button type="button" class="todo-del" data-todo-del="${esc(x.id)}" aria-label="${esc(tr('removeLabel', { task: x.t }))}">${icon('x', '✕')}</button>
        </div>`;
  }

  // Vorschläge für die leere Seite: nur, was zur Reise passt und noch nicht erledigt ist
  let suggesting = false; // nach dem ersten Tipp bleiben die übrigen stehen, bis man die Seite verlässt
  const dm = (iso) => fmtDate(iso);
  function suggestions(items) {
    const out = [];
    const add = (ic, t, sub = '') => out.push({ ic, t: oneLine(t, TEXT_MAX), sub });
    const started = typeof startDate === 'string' && startDate <= today();
    const country = typeof tripCountry === 'string' ? tripCountry : '';
    if (!started && country)
      add('identification-card', tr('vorschlag.einreise'), countryText(country));
    const isCar = (x) => /mietwagen/i.test(String(x || ''));
    const car = isCar(arrivalTransport)
      ? 0
      : places.findIndex((p, i) => i > 0 && isCar(p.transport));
    if (car >= 0) {
      const day = computedData[car]?.isoStart || '';
      if (!day || day >= today()) add('car', tr('vorschlag.fuehrerschein'), day ? tr('vorschlag.abholung', { d: dm(day) }) : ''); // prettier-ignore
    }
    (window.transit?.unbooked?.() || []).slice(0, 2).forEach(
      (x) =>
      add('ticket', tr(x.mode ? 'vorschlag.buchen' : 'vorschlag.transport', { mode: x.mode, to: x.to }), [dm(x.day), tr('vorschlag.keineBuchung')].filter(Boolean).join(', ')), // prettier-ignore
    );
    places
      .map((p, i) => ({ p, c: computedData[i] }))
      .filter(({ p, c }) => !String(p.hotel || '').trim() && p.nights > 0 && c && c.isoEnd > today())
      .slice(0, 2)
      .forEach(({ p, c }) => add('bed', tr('vorschlag.unterkunft', { to: String(p.name).replace(/ \(.*\)$/, '') }), tr('vorschlag.ab', { d: dm(c.isoStart) }))); // prettier-ignore
    if (!started) add('shield-check', tr('vorschlag.versicherung'));
    if (!localStorage.getItem('tp_last_full_backup')) add('cloud-arrow-up', tr('vorschlag.backup'), tr('vorschlag.keinBackup')); // prettier-ignore
    const have = new Set(items.map((x) => x.t));
    return out.filter((x) => x.t && !have.has(x.t)).slice(0, 6);
  }
  function suggestHtml(items) {
    if (items.length && !suggesting) return '';
    const list = suggestions(items);
    const rows = list
      .map(
        (x) =>
          `<button type="button" class="sugg-row" data-todo-add="${esc(x.t)}">${icon(x.ic, '•')}<span><b>${esc(x.t)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</span>${icon('plus', '+')}</button>`,
      )
      .join('');
    if (items.length)
      return rows
        ? `<p class="todo-sect">${tr('vorschlag.weitere')}</p><div class="sugg-list">${rows}</div>`
        : '';
    return `<div class="sugg-empty"><h2>${tr('vorschlag.titel')}</h2><p>${tr(rows ? 'vorschlag.hinweis' : 'emptyHint')}</p>${rows ? `<div class="sugg-list">${rows}</div>` : ''}</div>`;
  }

  function render() {
    const box = document.getElementById('todoContent');
    if (!box) return;
    const items = load();
    const open = items.filter((x) => !x.done).sort(byDue);
    const done = items.filter((x) => x.done).sort((a, b) => b.doneAt - a.doneAt);
    box.innerHTML = `
        <button type="button" class="todo-add-btn" id="todoNewBtn" aria-label="${tr('new')}">${icon('plus', '+')}</button>
        ${items.length ? '' : suggestHtml(items)}
        ${
          open.length
            ? `<p class="todo-sect">${tr('openCount', { n: open.length })}</p><div class="todo-list" aria-label="${tr('openList')}">${open.map(row).join('')}</div>`
            : items.length
              ? `<p class="todo-alldone">${tr('allDone')}</p>`
              : ''
        }
        ${
          done.length
            ? `<div class="todo-done-head">
                <button type="button" class="todo-done-toggle" id="todoDoneToggle" aria-expanded="${showDone}">${tr('doneCount', { n: done.length })} ${icon(showDone ? 'caret-down' : 'caret-right', showDone ? '▾' : '▸')}</button>
                ${showDone ? `<button type="button" class="link-btn todo-clear" id="todoClearDone">${tr('clearDone')}</button>` : ''}
            </div>
            ${showDone ? `<div class="todo-list" aria-label="${tr('doneList')}">${done.map(row).join('')}</div>` : ''}`
            : ''
        }${items.length ? suggestHtml(items) : ''}`;
    updateMenuCount(open.length);
  }
  function updateMenuCount(n) {
    const b = document.getElementById('menu-todos-count');
    if (b) {
      b.textContent = n ? String(n) : '';
      b.hidden = !n;
    }
  }

  function add(text) {
    const t = oneLine(text, TEXT_MAX);
    if (!t) return false;
    const items = load();
    if (items.length >= MAX) {
      showToast(tr('max', { n: MAX }));
      return false;
    }
    items.push({ id: uid(), t, due: '', dueTime: '', note: '', done: false, doneAt: 0 });
    save(items);
    haptic(12);
    return true;
  }
  function toggle(id, on) {
    const items = load(),
      it = items.find((x) => x.id === id);
    if (!it) return render();
    it.done = on;
    it.doneAt = on ? Date.now() : 0;
    save(items);
    haptic(on ? 15 : 8);
    render();
    if (on)
      window.uiPulse?.(
        document.querySelector(`[data-todo-toggle="${CSS.escape(id)}"]`)?.closest('.todo-check'),
      );
  }
  function remove(id) {
    const items = load(),
      idx = items.findIndex((x) => x.id === id);
    if (idx < 0) return;
    const [removed] = items.splice(idx, 1);
    save(items);
    haptic(10);
    render();
    showUndoToast(tr('removed', { task: removed.t }), () => {
      const cur = load();
      if (cur.some((x) => x.id === removed.id)) return;
      cur.splice(Math.min(idx, cur.length), 0, removed);
      save(cur);
      render();
    });
  }
  function clearDone() {
    const items = load(),
      before = items.slice();
    const rest = items.filter((x) => !x.done);
    if (rest.length === items.length) return;
    save(rest);
    haptic(10);
    render();
    showUndoToast(tr('doneDeleted', { n: items.length - rest.length }), () => {
      save(before);
      render();
    });
  }

  // ─── Bearbeiten-Dialog ──────────────────────────────────────────────────
  // id = null: neue Aufgabe (gleicher Dialog, ohne Löschen/Erledigt)
  function openEdit(id) {
    const it =
      id == null
        ? { t: '', due: '', dueTime: '', note: '', done: false }
        : load().find((x) => x.id === id);
    if (!it) return render();
    editId = id;
    document.getElementById('modal-todo-title').textContent = id == null ? tr('new') : tr('edit');
    document.getElementById('todoDeleteBtn').hidden = id == null;
    document.querySelector('#modal-todo .todo-done-field').hidden = id == null;
    document.getElementById('todo-text').value = it.t;
    document.getElementById('todo-due').value = it.due;
    document.getElementById('todo-time').value = it.dueTime;
    syncDueUi();
    document.getElementById('todo-note').value = it.note;
    document.getElementById('todo-done').checked = it.done;
    window.drafts?.open('modal-todo', id, {
      typed: ['todo-text', 'todo-note'],
      fields: ['todo-due', 'todo-time', 'todo-done'],
      after: syncDueUi,
    });
    document.getElementById('modal-todo').showModal();
    if (id == null) setTimeout(() => document.getElementById('todo-text').focus(), 60);
  }
  // Uhrzeit nur mit Datum; Hinweis auf die Erinnerung, sobald ein Datum gesetzt ist
  function syncDueUi() {
    const has = DATE_RE.test(document.getElementById('todo-due').value);
    const time = document.getElementById('todo-time');
    time.disabled = !has;
    if (!has) time.value = '';
    document.getElementById('todoRemHint').hidden = !has;
  }
  function saveEdit() {
    const t = oneLine(document.getElementById('todo-text').value, TEXT_MAX);
    if (!t) {
      showToast(tr('needText'));
      document.getElementById('todo-text').focus();
      return;
    }
    const dueRaw = document.getElementById('todo-due').value;
    const timeRaw = document.getElementById('todo-time').value;
    const items = load();
    if (editId == null) {
      if (items.length >= MAX) {
        showToast(tr('max', { n: MAX }));
        return;
      }
      items.push({ id: uid(), t, due: '', dueTime: '', note: '', done: false, doneAt: 0 });
    }
    const it = editId == null ? items[items.length - 1] : items.find((x) => x.id === editId);
    if (it) {
      const done = document.getElementById('todo-done').checked;
      const due = DATE_RE.test(dueRaw) ? dueRaw : '';
      Object.assign(it, {
        t,
        due,
        dueTime: due && TIME_RE.test(timeRaw) ? timeRaw : '',
        note: clean(document.getElementById('todo-note').value, NOTE_MAX),
      });
      if (done !== it.done) {
        it.done = done;
        it.doneAt = done ? Date.now() : 0;
      }
      save(items);
      haptic(12);
    }
    window.drafts?.done('modal-todo');
    document.getElementById('modal-todo').close();
    render();
  }

  function init() {
    const app = document.getElementById('app') || document.body;
    if (document.getElementById('modal-todo')) return;
    const tpl = document.createElement('template');
    tpl.innerHTML = `
    <dialog id="modal-todo" aria-labelledby="modal-todo-title">
        <h3 id="modal-todo-title">${tr('edit')}</h3>
        <div class="dialog-body">
            <div class="form-group"><label for="todo-text">${tr('task')}</label><input type="text" id="todo-text" maxlength="${TEXT_MAX}" autocomplete="off"></div>
            <div class="input-row todo-due-row">
                <div class="form-group"><label for="todo-due">${tr('dueDate')}</label><input type="date" id="todo-due"></div>
                <div class="form-group"><label for="todo-time">${tr('time')}</label><input type="time" id="todo-time"></div>
            </div>
            <p class="form-hint todo-rem-hint" id="todoRemHint" hidden>${tr('reminderHint')}</p>
            <div class="form-group"><label for="todo-note">${tr('note')}</label><textarea id="todo-note" rows="3" maxlength="${NOTE_MAX}"></textarea></div>
            <label class="todo-done-field"><input type="checkbox" id="todo-done"> ${tr('done')}</label>
        </div>
        <div class="dialog-actions">
            <button type="button" class="btn" id="todoSaveBtn">${tr('save')}</button>
            <button type="button" class="btn btn-secondary" data-todo-close>${tr('cancel')}</button>
            <button type="button" class="btn btn-secondary todo-del-btn" id="todoDeleteBtn">${tr('delete')}</button>
        </div>
    </dialog>`;
    app.appendChild(tpl.content);
    const dlg = document.getElementById('modal-todo');
    document.getElementById('todoSaveBtn').addEventListener('click', saveEdit);
    document.getElementById('todoDeleteBtn').addEventListener('click', () => {
      const id = editId;
      window.drafts?.done('modal-todo');
      dlg.close();
      remove(id);
    });
    dlg.querySelector('[data-todo-close]').addEventListener('click', () => dlg.close());
    document.getElementById('todo-due').addEventListener('input', syncDueUi);
    document.getElementById('todo-text').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveEdit();
      }
    });

    const view = document.getElementById('view-todos');
    view?.addEventListener('change', (e) => {
      const cb = e.target.closest('[data-todo-toggle]');
      if (cb) toggle(cb.dataset.todoToggle, cb.checked);
    });
    view?.addEventListener('click', (e) => {
      const t = e.target.closest(
        '[data-todo-edit],[data-todo-del],[data-todo-add],#todoDoneToggle,#todoClearDone,#todoNewBtn',
      );
      if (!t) return;
      if (t.id === 'todoNewBtn') openEdit(null);
      else if (t.dataset.todoAdd) {
        suggesting = true;
        if (add(t.dataset.todoAdd)) render();
        view.querySelector('[data-todo-add]')?.focus({ preventScroll: true });
      } else if (t.dataset.todoEdit) openEdit(t.dataset.todoEdit);
      else if (t.dataset.todoDel) remove(t.dataset.todoDel);
      else if (t.id === 'todoDoneToggle') {
        showDone = !showDone;
        render();
      } else if (t.id === 'todoClearDone') clearDone();
    });
    // Anzahl offener Aufgaben im Menü, auch ohne die Seite geöffnet zu haben
    updateMenuCount(load().filter((x) => !x.done).length);
    if (view?.classList.contains('active')) render();
  }

  window.todos = {
    // Beim Öffnen der Ansicht: Vorschläge nur, wenn die Liste leer ist
    render: () => {
      suggesting = false;
      render();
    },
    add,
    load,
  };
  // Erst nach dem Laden der Wörterbücher aufbauen; bei Sprachwechsel Dialog und Liste neu zeichnen.
  const start = () => i18nReady.then(init);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
  document.addEventListener('tp:langchange', () => {
    const dlg = document.getElementById('modal-todo');
    if (!dlg || dlg.open) return;
    dlg.remove();
    init();
    if (document.getElementById('view-todos')?.classList.contains('active')) render();
  });
})();
