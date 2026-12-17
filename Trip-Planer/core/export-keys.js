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
window.TP_EXPORT_KEYS = EXPORT_KEYS; // sync.js übernimmt die Liste (früher eigene Kopie ohne tp_todos)
