// ─── LOG-CAPTURE (Diagnose ohne Browser-DevTools, z. B. Chrome für Android) ─────
// Klassisches Skript (kein ES-Modul): die Namen hier sind für app.js und die übrigen Skripte
// sichtbar. Wird vor app.js geladen.
// Fängt console.log/warn/error ab und speichert sie zusätzlich in einem Puffer, der
// über den "Logs"-Tab im Menü einsehbar & kopierbar ist – wichtig, weil auf dem Handy
// (ohne angeschlossenes Desktop-DevTools) sonst niemand an diese Meldungen kommt.
const appLogs = [];
const MAX_LOGS = 800;
let lastLogKey = null,
  lastLogRepeat = 0;
function pushLog(level, args) {
  const time = new Date().toLocaleTimeString('de-DE', { hour12: false });
  const msg = args
    .map((a) => {
      if (typeof a === 'string') return a;
      if (a instanceof Error) return a.stack || `${a.name}: ${a.message}`;
      try {
        return JSON.stringify(a);
      } catch (e) {
        return String(a);
      }
    })
    .join(' ')
    // API-Keys/Tokens aus URLs entfernen (z. B. von Google Maps geloggte Script-URLs) – Logs sind kopierbar.
    .replace(/([?&](?:api_?key|key|access_token|token)=)[^&\s"']+/gi, '$1…');
  const key = `${level} ${msg}`;
  // Identische Folge-Meldungen zu einem Eintrag mit Zähler zusammenfassen.
  if (key === lastLogKey) {
    lastLogRepeat++;
    appLogs[appLogs.length - 1] = `[${time}] ${key} (×${lastLogRepeat})`;
    return;
  }
  lastLogKey = key;
  lastLogRepeat = 1;
  appLogs.push(`[${time}] ${key}`);
  if (appLogs.length > MAX_LOGS + 100) appLogs.splice(0, appLogs.length - MAX_LOGS);
}
// Abgefangene Fehler, die bewusst nicht stören sollen (Speicher voll, kaputter Cache-Eintrag, fehlende Rechte …):
// nur ins Protokoll, nicht in die Oberfläche. Ort = erste Zeile im Stack, gleiche Meldungen fasst pushLog zusammen.
function softErr(e) {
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
      'Abgefangen:',
      e && e.name ? `${e.name}: ${e.message}` : String(e),
      where ? `(${where})` : '',
    ]);
  } catch (_) {
    /* Protokoll darf nie selbst einen Fehler werfen */
  }
}
window.softErr = softErr;
// Leitet console.log/warn/error und unbehandelte Fehler zusätzlich in den Puffer um (nur einmal).
let logCaptureOn = false;
function initLogCapture() {
  if (logCaptureOn) return;
  logCaptureOn = true;
  const orig = {
    log: console.log.bind(console),
    warn: console.warn.bind(console),
    error: console.error.bind(console),
  };
  console.log = (...a) => {
    pushLog('LOG', a);
    orig.log(...a);
  };
  console.warn = (...a) => {
    pushLog('WARN', a);
    orig.warn(...a);
  };
  console.error = (...a) => {
    pushLog('ERROR', a);
    orig.error(...a);
  };
  window.addEventListener('error', (e) =>
    pushLog('ERROR', [e.message, e.filename + ':' + e.lineno]),
  );
  window.addEventListener('unhandledrejection', (e) =>
    pushLog('ERROR', ['Unhandled Promise Rejection:', e.reason]),
  );
}
// Kopie des Puffers (Logs-Tab, Kopieren)
function getLogs() {
  return appLogs.slice();
}
// Puffer leeren
function clearLogs() {
  appLogs.length = 0;
  lastLogKey = null;
  lastLogRepeat = 0;
}
initLogCapture();

// Google meldet Key-/Billing-/API-Aktivierungsfehler über den globalen gm_authFailure-
// Callback (zusätzlich zu console.error, das oben schon mitgeschnitten wird).
window.gm_authFailure = function () {
  pushLog('ERROR', ['gm_authFailure: Google Maps Key/Billing/API-Problem']);
};
