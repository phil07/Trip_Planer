// Tests für die Kern-Skripte unter Trip-Planer/core/ (klassische Skripte, in einer vm geladen).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, run } from './helpers.mjs';

// Eigene console je Test: initLogCapture überschreibt deren Methoden
const fakeConsole = () => ({ log() {}, warn() {}, error() {} });
const loadLogging = () => {
  const { ctx } = run(
    `${read('core/logging.js')}\n;__out = { pushLog, getLogs, clearLogs, initLogCapture };`,
    { console: fakeConsole(), __out: null },
  );
  return { ...ctx.__out, console: ctx.console };
};

test('logging: console-Ausgaben landen im Puffer, Schlüssel in URLs werden gekürzt', () => {
  const { getLogs, console } = loadLogging();
  console.log('Hallo', { a: 1 });
  console.error('https://x.test/api?key=GEHEIM123&q=1');
  const logs = getLogs();
  assert.equal(logs.length, 2);
  assert.match(logs[0], /LOG Hallo \{"a":1\}$/);
  assert.match(logs[1], /ERROR https:\/\/x\.test\/api\?key=…&q=1$/);
  assert.doesNotMatch(logs.join('\n'), /GEHEIM/);
});

test('logging: gleiche Folgemeldungen werden mit Zähler zusammengefasst', () => {
  const { getLogs, pushLog } = loadLogging();
  pushLog('WARN', ['gleich']);
  pushLog('WARN', ['gleich']);
  pushLog('WARN', ['gleich']);
  assert.equal(getLogs().length, 1);
  assert.match(getLogs()[0], /WARN gleich \(×3\)$/);
});

test('logging: getLogs liefert eine Kopie, clearLogs leert den Puffer', () => {
  const { getLogs, clearLogs, pushLog } = loadLogging();
  pushLog('LOG', ['eins']);
  getLogs().push('von außen');
  assert.equal(getLogs().length, 1);
  clearLogs();
  assert.equal(getLogs().length, 0);
  pushLog('LOG', ['eins']); // nach dem Leeren wieder ein neuer Eintrag, kein Zähler
  assert.match(getLogs()[0], /LOG eins$/);
});

test('logging: initLogCapture wickelt console nur einmal ein', () => {
  const { getLogs, initLogCapture, console } = loadLogging();
  initLogCapture();
  console.warn('einmal');
  assert.equal(getLogs().length, 1);
  assert.doesNotMatch(getLogs()[0], /×2/);
});

// ───────────────────────── Export-Schlüssel ─────────────────────────
const loadKeys = () => {
  const { ctx, win } = run(`${read('core/export-keys.js')}\n;__out = EXPORT_KEYS;`, {
    __out: null,
  });
  return { keys: [...ctx.__out], win };
};

test('export-keys: enthält die Reisedaten, jeder Schlüssel einmal, alle mit tp_', () => {
  const { keys } = loadKeys();
  for (const k of ['tp_places', 'tp_acts', 'tp_plan', 'tp_journal', 'tp_todos', 'tp_start'])
    assert.ok(keys.includes(k), k);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.every((k) => /^tp_[a-z_]+$/.test(k)));
});

test('export-keys: keine Zugangsdaten (API-Schlüssel, Tokens) im Export', () => {
  const { keys } = loadKeys();
  assert.deepEqual(
    keys.filter((k) => /key|token|secret|pass|cred|auth/.test(k)),
    [],
  );
});

// ───────────────────────── Konfiguration ─────────────────────────
test('config: Google-Anmeldung nur mit Web-Client-ID und Scope drive.appdata', () => {
  const { ctx } = run(
    `${read('core/config.js')}\n;__out = { TP_SYNC_CLIENT_ID, TP_SYNC_SCOPE, TP_DRIVE_API, TP_DRIVE_UPLOAD };`,
    { __out: null },
  );
  const c = ctx.__out;
  assert.match(c.TP_SYNC_CLIENT_ID, /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/);
  // Nur der versteckte App-Ordner, kein Zugriff auf die übrigen Drive-Dateien
  assert.equal(c.TP_SYNC_SCOPE, 'https://www.googleapis.com/auth/drive.appdata');
  assert.ok(
    [c.TP_DRIVE_API, c.TP_DRIVE_UPLOAD].every((u) => u.startsWith('https://www.googleapis.com/')),
  );
});
