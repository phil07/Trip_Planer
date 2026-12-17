// ─── EXPORT-SCHLÜSSEL ────────────────────────────────────────────────────
// Welche localStorage-Schlüssel zu den Reisedaten gehören: JSON-Export, vollständiges Backup,
// Teilen, Abgleich zwischen Tabs. Klassisches Skript, lädt vor app.js und sync.js.
const EXPORT_KEYS = [
  'tp_places',
  'tp_acts',
  'tp_plan',
  'tp_return_booking',
  'tp_budget',
  'tp_journal',
  'tp_pack',
  'tp_start',
  'tp_tripname',
  'tp_tripcountry',
  'tp_tripcountry_manual',
  'tp_return',
  'tp_arrival',
  'tp_theme',
  'tp_fx_ccy',
  'tp_emergency',
  'tp_todos',
  'tp_dayorder_manual',
];
// Drive-Abgleich (sync.js): dieselben Schlüssel plus das Tagesbudget. Die Reihenfolge bleibt wie
// früher in sync.js (Tagesbudget vor den ToDos), damit der Inhalt der Sync-Datei gleich aussieht.
const SYNC_EXPORT_KEYS = Object.freeze(
  EXPORT_KEYS.flatMap((k) => (k === 'tp_todos' ? ['tp_daily_budget', k] : [k])),
);
