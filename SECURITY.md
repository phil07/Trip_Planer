# Sicherheit von Trip Planer

Stand: Review von `Trip-Planer/features/vault.js`, `features/documents.js`, `sync.js`,
`core/config.js` und `_headers` (App-Version v438). Offene Punkte mit Priorität stehen in
[SECURITY_FINDINGS.md](SECURITY_FINDINGS.md).

Schwachstellen bitte nicht öffentlich als Issue melden, sondern direkt an den Betreiber (siehe
Impressum der App).

## Überblick

Die App läuft vollständig im Browser bzw. in der Android-App (Capacitor). Es gibt keinen eigenen
Server, der Reisedaten speichert. Daten verlassen das Gerät nur

- verschlüsselt in den versteckten App-Ordner des eigenen Google Drive (Abgleich),
- verschlüsselt als vollständiges Backup (Datei, die der Nutzer selbst speichert),
- unverschlüsselt als JSON-Export bzw. Teilen-Link, wenn der Nutzer das ausdrücklich wählt
  (ohne Dokumente, Fotos und Zugangsdaten – siehe `EXPORT_KEYS` in `core/export-keys.js`).

## Schlüsselableitung (Sync-Passwort)

| Punkt       | Umsetzung                                                                                                                                    |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Verfahren   | PBKDF2 mit HMAC-SHA-256 (WebCrypto `deriveKey`)                                                                                              |
| Iterationen | 600.000 (`ITER` in `vault.js`, wird in jeder Datei gespeichert) – entspricht der OWASP-Empfehlung 2023 für PBKDF2-SHA-256                    |
| Salt        | 16 Byte aus `crypto.getRandomValues`, je Tresor neu; liegt in `tp-vault.json` in Drive                                                       |
| Ergebnis    | AES-256-GCM-Schlüssel, **nicht exportierbar** (`extractable: false`)                                                                         |
| Passwort    | wird nirgends gespeichert; Mindestlänge 8 Zeichen                                                                                            |
| Prüfwert    | der feste Text `trip-planer-vault`, mit dem abgeleiteten Schlüssel verschlüsselt; erlaubt die Passwortprüfung ohne das Passwort zu speichern |

Argon2 steht in WebCrypto nicht zur Verfügung; eine JS/WASM-Implementierung wäre zusätzlicher
Fremdcode im sicherheitskritischen Pfad. PBKDF2 mit hoher Iterationszahl ist hier die bewusste Wahl.

## Verschlüsselung

| Daten                                      | Verfahren                                                                                                                                                                                                                                                    |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Reisedaten in Drive (`trip-planer-*.json`) | Hybrid: je Datei ein zufälliger AES-256-GCM-Schlüssel, eingewickelt mit RSA-OAEP (3072 Bit, SHA-256). Ältere Dateien ohne Schlüsselpaar: AES-256-GCM direkt mit dem Passwort-Schlüssel (wird weiter gelesen)                                                 |
| Dokumente in Drive (`tp-doc-*.bin`)        | dasselbe Hybrid-Verfahren, binär                                                                                                                                                                                                                             |
| Geheimer RSA-Schlüssel                     | in `tp-vault.json` mit dem Passwort-Schlüssel (AES-GCM) verschlüsselt; auf dem Gerät nicht exportierbar in IndexedDB                                                                                                                                         |
| Vollständiges Backup (`.tpbackup`)         | Container `TPBK2` + Rundenzahl (4 Byte) + Salt (16 Byte) + IV (12 Byte) + AES-256-GCM-Chiffrat (bis v490 `TPBK1` ohne Rundenzahl, weiter lesbar); Schlüssel per PBKDF2 (600.000) aus dem Backup-Passwort. Fotos und Dokumente zusätzlich mit SHA-256 geprüft |
| Dokumente lokal (IndexedDB)                | AES-256-GCM mit einem zufälligen, nicht exportierbaren Schlüssel je Reise                                                                                                                                                                                    |

**IV-Erzeugung:** Jede Verschlüsselung erzeugt einen neuen 96-Bit-IV mit
`crypto.getRandomValues` (`encWith` in `vault.js`). Ein IV wird nie wiederverwendet; bei
zufälligen IVs liegt die sichere Grenze bei rund 2³² Nachrichten je Schlüssel – weit über
dem, was eine Reise-App erzeugt. AES-GCM liefert Vertraulichkeit und Integrität zugleich:
veränderte oder abgeschnittene Daten werden beim Entschlüsseln abgelehnt (Fehlercode `bad-key`
bzw. `corrupt`).

## Schlüsselspeicherung

- **Passwort-Schlüssel und geheimer RSA-Schlüssel**: als nicht exportierbare `CryptoKey`-Objekte
  in IndexedDB (`tp_vault`). Sie lassen sich im Browser verwenden, aber nicht auslesen oder
  kopieren. Nie in `localStorage`, nie im Klartext.
- **Mit Fingerabdruck (nur Android-App)**: Das Passwort liegt im Android-Keystore hinter der
  biometrischen Prüfung; der abgeleitete Schlüssel lebt nur im Arbeitsspeicher und wird 5 Minuten
  nach dem Verlassen der App verworfen. Die dauerhaften Schlüssel in IndexedDB werden dabei gelöscht.
- **Google-Zugriffstoken** (`tp_sync_token`): kurzlebig (rund 1 Stunde) in `localStorage`; Scope nur
  `drive.appdata`. Siehe Findings.
- **API-Schlüssel der Dienste** (Google Places, Mapbox …): vom Nutzer in den Einstellungen
  eingetragen, in `localStorage`. Nie im Repository, nie in Export/Backup/Teilen. Siehe Findings.

## Google OAuth

- Client-ID und Scope stehen in `core/config.js`. Die Client-ID ist öffentlich; sie muss in der
  Google Cloud Console auf die eigenen Domains beschränkt sein („Autorisierte JavaScript-Quellen“),
  der Kommentar in `core/config.js` weist darauf hin.
- Scope `https://www.googleapis.com/auth/drive.appdata`: nur der versteckte App-Ordner, kein Zugriff
  auf andere Dateien im Drive.

## Content-Security-Policy

Die CSP steht in `Trip-Planer/_headers` (mit Begründung je Direktive) und gilt für die
veröffentlichte PWA. Kernpunkte: kein Inline-JavaScript, kein `eval` (Ereignisse über `data-click`
in `handlers.js`), `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`. Ausnahmen mit
Begründung: `'wasm-unsafe-eval'` (Texterkennung), `style-src 'unsafe-inline'` (Style-Attribute),
`https:` für Bilder und Verbindungen (Fotos und Daten vieler Dienste). Ein Browser-Test lädt die
App mit der echten CSP und schlägt bei Verstößen fehl.

## Weitere Maßnahmen

- Android: Systembackup aus, FileProvider auf den Dokumenten-Cache beschränkt.
- Protokoll (Logs-Tab): API-Schlüssel und Tokens in URLs werden beim Mitschreiben gekürzt
  (`pushLog` in `core/logging.js`).
- Drive-Abgleich: Konflikte werden nicht still überschrieben; ein Fehler bei einem einzelnen
  Dokument führt nie zur Meldung „vollständig synchronisiert“ (siehe `docs/BACKUP.md`).
- Karte auf Englisch/Japanisch (`features/basemap.js`): MapLibre liegt fest in `Trip-Planer/vendor/` (kein CDN, keine
  CSP-Ausnahme). Von OpenFreeMap kommen nur Daten (Stil, Schriften, Kacheln), kein Code; Kachel-Adressen gelten nur,
  wenn sie auf `tiles.openfreemap.org` zeigen.
- Vorschaubilder offizieller Websites (`worker/siteimage.js`): Der Worker ruft dafür fremde Seiten ab. Die App
  schickt keine Adresse, nur die Kennung eines OpenStreetMap-Eintrags; die Website liest der Worker selbst
  daraus. Erlaubt sind nur https und öffentliche Namen (keine IP-Adressen, internen Endungen, anderen Ports oder
  Zugangsdaten), jede der höchstens drei Weiterleitungen wird neu geprüft. Grenzen: 256 KB HTML, 8 Sekunden,
  120 Abfragen je IP in 10 Minuten. Zurück geht nie Seiteninhalt, nur Adresse, Art und Größe des Bildes.
  Restrisiko: OpenStreetMap kann jeder bearbeiten – ein falscher Eintrag kann ein unpassendes Bild liefern.
