// ─── ZURÜCK ─────────────────────────────────────────────────────────────────
// „Zurück“ (Android-Geste, Browser) macht den letzten Schritt rückgängig: zuerst das offene Fenster, dann Packliste
// oder Menü, dann die Ansicht davor. Erst auf der Startseite verlässt es die App.
// Browser: Für jeden offenen Schritt steht ein Eintrag im Verlauf ({ tpd: Tiefe }). sync() gleicht die Zahl der
// Einträge an den Zustand der App an. Android-Hülle: MainActivity fragt window.appBack() direkt.
(() => {
  'use strict';
  const MAX_TRAIL = 12;
  const trail = []; // besuchte Ansichten vor der aktuellen: { id, title }
  const dialogs = []; // in der Reihenfolge des Öffnens
  let depth = 0,
    waiting = false, // eigener Sprung im Verlauf läuft, das nächste popstate gehört dazu
    leaving = false,
    timer = 0;

  const openDialogs = () => dialogs.filter((d) => d.open && d.isConnected);
  const menuOpen = () => !!document.getElementById('app')?.classList.contains('menu-open');
  const packOpen = () => !!window.isPackSheetOpen?.();
  const steps = () =>
    openDialogs().length + (packOpen() ? 1 : 0) + (menuOpen() ? 1 : 0) + trail.length;

  // Genau einen Schritt zurück; false, wenn nichts offen ist
  function step() {
    const dlg = openDialogs().pop();
    if (dlg) {
      // Wie Escape: Fenster mit eigener Abbruch-Logik (geteilte Reise annehmen) erledigen das selbst
      if (dlg.dispatchEvent(new Event('cancel', { cancelable: true })) && dlg.open) dlg.close();
    } else if (packOpen()) window.closePackSheet();
    else if (menuOpen()) window.setMenuOpen(false);
    else if (trail.length) {
      const v = trail.pop();
      // Der Titel des Sprachführers steht nicht in VIEW_TITLE_KEYS: aktuell lesen, sonst käme er nach einem
      // Sprachwechsel in der alten Sprache zurück
      const title = (v.id === 'view-phrases' && window.textOf?.('menu-phrases-label')) || v.title;
      window.switchView(v.id, title, true);
    } else return false;
    return true;
  }

  function reconcile() {
    if (waiting || leaving) return;
    const want = steps();
    try {
      while (depth < want) history.pushState({ tpd: ++depth }, '', location.href);
      if (depth > want) {
        waiting = true;
        history.go(want - depth);
        // Bleibt das Ereignis aus, nicht für immer warten
        setTimeout(() => {
          if (!waiting) return;
          waiting = false;
          depth = history.state?.tpd ?? depth;
        }, 1000);
      }
    } catch (e) {
      window.softErr?.(e, 'Verlauf');
    }
  }
  function sync() {
    clearTimeout(timer);
    // Neue Schritte sofort eintragen (der Browser zählt nur Einträge, die auf ein Tippen folgen); überzählige kurz
    // stehen lassen – oft öffnet sich gleich das nächste Fenster oder die Seite lädt neu.
    timer = setTimeout(reconcile, steps() < depth ? 150 : 0);
  }
  window.addEventListener('popstate', (e) => {
    const d = e.state?.tpd;
    if (typeof d !== 'number') return; // fremder Eintrag, z. B. ein Sprungziel (#…)
    const back = d < depth && !waiting;
    waiting = false;
    depth = d;
    if (back) step();
    sync();
  });
  for (const ev of ['beforeunload', 'pagehide'])
    window.addEventListener(ev, () => (leaving = true));
  window.addEventListener('pageshow', () => (leaving = false));

  if (typeof HTMLDialogElement !== 'undefined') {
    const show = HTMLDialogElement.prototype.showModal;
    HTMLDialogElement.prototype.showModal = function () {
      const r = show.apply(this, arguments);
      const i = dialogs.indexOf(this);
      if (i >= 0) dialogs.splice(i, 1);
      dialogs.push(this);
      sync();
      return r;
    };
    document.addEventListener('close', sync, true); // „close“ steigt nicht auf, daher in der Fangphase
  }
  try {
    if (typeof history.state?.tpd === 'number') depth = history.state.tpd;
    else history.replaceState({ ...history.state, tpd: 0 }, '', location.href);
  } catch (e) {
    window.softErr?.(e, 'Verlauf');
  }

  window.backNav = {
    sync,
    // Wechsel der Ansicht: von = { id, title }. Die Startseite ist der Anfang, dort beginnt der Weg neu.
    visit(from, to) {
      if (to === 'view-home') trail.length = 0;
      else if (from?.id && from.id !== to) {
        trail.push(from);
        if (trail.length > MAX_TRAIL) trail.splice(1, 1);
      }
      sync();
    },
  };
  window.appBack = () => {
    const done = step();
    if (done) sync();
    return done;
  };
})();
