// ─── ABGEFANGENE FEHLER ──────────────────────────────────────────────────
// Klassisches Skript, lädt nach core/logging.js (nutzt pushLog) und vor app.js.

// Fehler, die bewusst nicht stören sollen (Speicher voll, kaputter Cache-Eintrag, fehlende Rechte …):
// nur ins Protokoll, nicht in die Oberfläche. Ort = erste Zeile im Stack, gleiche Meldungen fasst
// pushLog zusammen.
//   softErr(e)                      – nur protokollieren
//   softErr(e, 'Drive-Abgleich')    – mit Kontext im Protokoll
//   softErr(e, ctx, { retry: fn })  – zusätzlich fn bis zu 3-mal erneut versuchen (Wartezeit
//                                     verdoppelt sich: 500 ms, 1 s, 2 s); liefert ein Promise mit
//                                     dem Ergebnis von fn oder lehnt mit dem letzten Fehler ab.
//                                     Für idempotente Vorgänge wie Sync-Abfragen gedacht.
const SOFT_RETRY_MAX = 3;
function softErr(e, context, opts) {
  try {
    const where = (
      e && e.stack
        ? String(e.stack)
            .split('\n')
            .find((l) => /:\d+:\d+/.test(l)) || ''
        : ''
    )
      .trim()
      .replace(/^at\s+/, '');
    pushLog('WARN', [
      typeof context === 'string' && context ? `Abgefangen (${context}):` : 'Abgefangen:',
      e && e.name ? `${e.name}: ${e.message}` : String(e),
      where ? `(${where})` : '',
    ]);
  } catch (_) {
    /* Protokoll darf nie selbst einen Fehler werfen */
  }
  if (opts && typeof opts.retry === 'function') return retryAfterError(opts.retry, context, opts);
}
async function retryAfterError(fn, context, { attempts = SOFT_RETRY_MAX, baseMs = 500 } = {}) {
  const max = Math.max(1, Math.min(SOFT_RETRY_MAX, Number(attempts) || SOFT_RETRY_MAX));
  for (let i = 1; ; i++) {
    await new Promise((r) => setTimeout(r, baseMs * 2 ** (i - 1)));
    try {
      return await fn(i);
    } catch (err) {
      const label = `${typeof context === 'string' && context ? context + ', ' : ''}Versuch ${i}/${max}`;
      softErr(err, label);
      if (i >= max) throw err;
    }
  }
}
window.softErr = softErr;
