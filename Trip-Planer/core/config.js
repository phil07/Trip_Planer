// ─── KONFIGURATION ───────────────────────────────────────────────────────
// Feste Werte für die Anmeldung bei Google und den Drive-Abgleich. Klassisches Skript, lädt vor
// app.js und sync.js.
//
// Google-Anmeldung (OAuth-Client „Webanwendung“ in der Google Cloud Console):
// - Die Client-ID ist kein Geheimnis – sie steht in jeder Web-App im Quelltext. Geschützt wird sie
//   über die Einschränkung in der Cloud Console: Unter „Autorisierte JavaScript-Quellen“ dürfen
//   nur die eigenen Domains stehen (die veröffentlichte PWA, für Tests http://localhost). Ohne
//   diese Einschränkung könnte eine fremde Seite die ID für eigene Anmeldedialoge nutzen.
// - Scope nur drive.appdata: Die App sieht ausschließlich ihren eigenen, versteckten App-Ordner,
//   nicht die übrigen Dateien im Drive.
// - Wer eine eigene Instanz betreibt, trägt hier die eigene Client-ID ein.
// Geheime Schlüssel (API-Keys der Dienste) gehören nie hierher, sondern in die Einstellungen der App.
const TP_SYNC_CLIENT_ID =
  '892793329409-u0v9ku7011acd7vss7imbumcrbgjmlhr.apps.googleusercontent.com';
const TP_SYNC_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

// Google Drive API (v3)
const TP_DRIVE_API = 'https://www.googleapis.com/drive/v3/files';
const TP_DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
