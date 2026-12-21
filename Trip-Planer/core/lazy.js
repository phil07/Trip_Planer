// ─── Skripte erst bei Bedarf laden ─────────────────────────────────────────────
// loadScriptOnce(url, integrity) fügt ein <script> ein und liefert ein Promise. Derselbe Aufruf lädt nie
// zweimal: das Promise je Adresse wird gemerkt. Schlägt das Laden fehl (z. B. offline ohne Cache), wird der
// Eintrag verworfen, damit ein späterer Versuch es erneut probieren kann.
// Mit `integrity` (Subresource Integrity) führt der Browser eine veränderte Datei nicht aus. Kein eval,
// kein Inline-Skript. Die CSP (`_headers`) erlaubt nur die exakten CDN-Pfade der Bibliotheken.
(() => {
  'use strict';
  const loaded = new Map();
  function loadScriptOnce(url, integrity) {
    if (loaded.has(url)) return loaded.get(url);
    const p = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = url;
      if (integrity) s.integrity = integrity;
      s.async = true;
      s.crossOrigin = 'anonymous';
      s.onload = () => resolve();
      s.onerror = () => {
        s.remove();
        console.error('Skript konnte nicht geladen werden:', url);
        reject(new Error('Skript konnte nicht geladen werden: ' + url));
      };
      document.head.appendChild(s);
    });
    loaded.set(url, p);
    p.catch(() => loaded.delete(url));
    return p;
  }
  window.loadScriptOnce = loadScriptOnce;
})();
