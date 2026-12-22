# Verbesserungen (Auftrag „Schritt-für-Schritt-Verbesserung“)

> **Aktueller Stand: v470.** Dieses Dokument ist ein Verlauf nach Runden (1, 2, 3). Die Abschnitte
> „Offene Punkte“ der Runden 1 und 2 sind historisch. **Maßgeblich für F1–F6 ist
> [SECURITY_FINDINGS.md](SECURITY_FINDINGS.md):** F1 teilweise behoben (Restrisiko: Tesseract-Worker,
> WASM-Kern und Sprachdaten ohne SRI), F2 behoben mit Einschränkungen. Lazy Loading: siehe Runde 3.
> Aktuell 240 Unit-Tests, 178 Browser-Tests, Coverage 55,29 % (Schwelle 54,66 %).

## Baseline (vor Phase 1)

Stand: Commit `8e4d44b` auf `main` (App-Version v431).

| Messgröße                          | Wert                                                                               |
| ---------------------------------- | ---------------------------------------------------------------------------------- |
| Unit-Tests (`npm test`)            | 189                                                                                |
| Browser-Tests (`npm run test:e2e`) | 166                                                                                |
| `Trip-Planer/app.js`               | 8.929 Zeilen, 571 KB                                                               |
| `Trip-Planer/sync.js`              | 903 Zeilen, 47 KB                                                                  |
| `Trip-Planer/index.html`           | 587 Zeilen, 46 KB                                                                  |
| Cache-Version                      | `trip-planer-v431` (`sw.js` leitet den Cache aus `APP_VERSION` in `version.js` ab) |

Sicherungspunkt: Tag `pre-improvements-20261216` auf `8e4d44b`. Der Tag konnte aus der
Arbeitsumgebung nicht zu GitHub übertragen werden (Proxy erlaubt nur Branch-Pushes) – bei Bedarf
in GitHub unter _Releases → Tags_ auf diesen Commit anlegen.

### Abweichungen vom Auftrag

- **Deploy-Freigabe**: auf Wunsch nicht eingebaut – `main` veröffentlicht weiterhin automatisch,
  sobald alle Tests grün sind.
- **Build-Schritt**: Das Projekt hat bereits einen (`scripts/build.mjs`: kopiert nach `dist/` und
  verkleinert mit esbuild, ohne Bündeln). Die Skripte sind klassische Skripte mit gemeinsamen
  globalen Namen, keine ES-Module – der Build bricht bei `import`/`export` bewusst ab.
- **Cache-Version**: Es gibt kein `CACHE_VERSION`; die Rolle übernimmt `APP_VERSION`
  (wird bei jeder Änderung unter `Trip-Planer/` erhöht, CI prüft das).

## Ergebnis

Alle Commits liegen direkt auf `main`. Nach jedem Push war CI vollständig grün: Version, Unit-,
Browser- und Lint-Tests, Android-Build und Veröffentlichung. App-Version jetzt v448.

| Messgröße                                            | vorher               | nachher                                        |
| ---------------------------------------------------- | -------------------- | ---------------------------------------------- |
| Unit-Tests                                           | 189                  | 200 (+11 für `core/`)                          |
| Browser-Tests                                        | 166                  | 168                                            |
| `app.js`                                             | 8.929 Zeilen, 571 KB | 14.505 Zeilen, 583 KB                          |
| `sync.js`                                            | 903 Zeilen, 47 KB    | 1.326 Zeilen, 51 KB                            |
| ESLint                                               | –                    | 0 Fehler, ca. 100 Warnungen (ungenutzte Namen) |
| axe-core (WCAG 2 A/AA + Best Practice, 14 Ansichten) | 4 Regeln verletzt    | 0                                              |

Die höheren Zeilenzahlen kommen von der Prettier-Formatierung (2 Leerzeichen, 100 Zeichen
Breite): Lange Zeilen werden umbrochen. Inhaltlich sind beide Dateien kleiner geworden.

### Phase 1 – Linting und Formatierung

- `.editorconfig`, ESLint 9 (`eslint.config.mjs`), Prettier (`.prettierrc`, `.prettierignore`)
- Skripte `lint`, `format`, `format:check`; Workflow `.github/workflows/lint.yml` (PRs und `main`)
- Die App-Skripte teilen sich globale Namen. Damit `no-undef` trotzdem greift, liest die
  ESLint-Config deren oberste Deklarationen mit dem Parser aus.
- `eqeqeq` steht auf `smart`: `== null` bleibt als bewusste Prüfung auf null und undefined
  erlaubt.

### Phase 2 – Modularisierung

Neue klassische Skripte unter `Trip-Planer/core/`. Sie laden vor `app.js` und stehen in der
Precache-Liste von `sw.js`:

| Datei            | Inhalt                                                                                                                |
| ---------------- | --------------------------------------------------------------------------------------------------------------------- |
| `logging.js`     | Log-Puffer, `pushLog`, `initLogCapture()`, `getLogs()`, `clearLogs()`, `gm_authFailure`                               |
| `errors.js`      | `softErr(e, context, { retry })` – neu: Kontext und optionale Wiederholung (höchstens 3 Versuche, 500 ms / 1 s / 2 s) |
| `export-keys.js` | `EXPORT_KEYS` und `SYNC_EXPORT_KEYS` (gleiche Reihenfolge wie bisher)                                                 |
| `config.js`      | Google-Client-ID, Scope, Drive-Endpunkte, mit Hinweis auf die Origin-Beschränkung                                     |

`window.TP_EXPORT_KEYS` entfällt. `sync.js` nutzt jetzt die gemeinsame Liste.

### Phase 3 – Sicherheits-Review (nur Doku)

`SECURITY.md`, `SECURITY_FINDINGS.md` (F1–F6, zwei davon Mittel) und Kommentare zu jeder
CSP-Direktive in `Trip-Planer/_headers`.

### Phase 4 – Barrierefreiheit

`<header>`, `<main>` je Ansicht, `<aside>` für das Installations-Banner. Überschriften ohne
Sprünge (über `aria-level`), Logs per Tastatur scrollbar, Fokusring in den Währungsfeldern,
`aria-live`/`role` für Status- und Fehlermeldungen. Update-Hinweis und Installations-Banner sind
per Tastatur korrekt erreichbar.

Geprüft mit:

- Screenshots aller 14 Ansichten vor und nach jedem Schritt: pixelgleich, außer zeitabhängigem
  Inhalt
- axe-core
- einem Tastatur-Rundgang: Tab-Reihenfolge, sichtbarer Fokus, Escape schließt das Menü

## Offene Punkte

- **Phase 5 (Performance/Lazy Loading)**: _(Stand Runde 1; erledigt, siehe Runde 3)_ nicht begonnen. Vorschlag: Branch
  `perf/lazy-loading`. Feature-Skripte und Bibliotheken werden schon heute teilweise erst bei
  Bedarf geladen (z. B. pdf.js, Tesseract).
- **Sicherheits-Findings F1 und F2** _(Stand Runde 1; seit Runde 3 behoben bzw. teilweise behoben, siehe SECURITY_FINDINGS.md)_ (CDN-Skripte ohne SRI, API-Schlüssel im Klartext in
  `localStorage`) auf eigenem Branch beheben. Sie berühren CSP und Verschlüsselung.
- **Kriterium „`app.js` und `sync.js` unter 400 Zeilen“** nicht erreicht. Die fünf vorgegebenen
  Extraktionen umfassen zusammen rund 180 Zeilen. Für das Ziel müssten Dutzende weitere Module
  entstehen; das gehört auf einen Branch.
- **Screenreader**: automatisiert geprüft (axe-core, Accessibility-Baum). Ein Test mit echtem
  NVDA, VoiceOver oder TalkBack steht aus.
- **Tag `pre-improvements-…`**: muss in GitHub von Hand angelegt werden (siehe Baseline).

---

# Runde 2 (Auftrag „Weitere Verbesserungen“)

## Baseline (vor Runde 2, Stand v448, Commit 99a9da8)

| Messgröße            | Wert                                                                    |
| -------------------- | ----------------------------------------------------------------------- |
| Unit-Tests           | 200 bestanden                                                           |
| Browser-Tests (E2E)  | 168 bestanden                                                           |
| Coverage             | nicht gemessen (kein Werkzeug)                                          |
| `app.js` / `sync.js` | 14.505 Zeilen (583 KB) / 1.326 Zeilen (51 KB)                           |
| `index.html`         | 1.484 Zeilen                                                            |
| `CACHE_VERSION`      | `v448` (`APP_VERSION` in `Trip-Planer/version.js`, daraus der SW-Cache) |
| Lint / Format        | 0 Fehler (nur Warnungen) / Prettier sauber                              |

Externe Abhängigkeiten zur Laufzeit (nicht über npm, daher nicht von Dependabot erfasst):

| Bibliothek                 | Version  | Quelle                                    | Verwendung                       |
| -------------------------- | -------- | ----------------------------------------- | -------------------------------- |
| pdf.js                     | 3.11.174 | cdnjs (`pdf.min.js`, `pdf.worker.min.js`) | Buchungs-PDFs lesen              |
| pdfjs-dist (Assets)        | 3.11.174 | jsDelivr                                  | Schriften/CMaps für pdf.js       |
| Tesseract.js               | 5.1.1    | jsDelivr                                  | Texterkennung in Fotos           |
| @zxing/library             | 0.21.3   | jsDelivr                                  | QR-/Barcodes in Buchungen        |
| Google Identity Services   | –        | accounts.google.com/gsi/client            | Anmeldung für den Drive-Abgleich |
| Leaflet                    | lokal    | `Trip-Planer/vendor/leaflet`              | Karte (im Precache)              |
| qrcode-generator, Phosphor | lokal    | `Trip-Planer/vendor/`                     | QR-Codes, Symbole                |

Die CDN-Skripte haben noch keine Integritätsprüfung (Finding F1). Ihre Erreichbarkeit prüft jetzt
wöchentlich `.github/workflows/cdn-check.yml`.

**Tag `pre-improvements-round2-20261220`**: Der Proxy dieser Sitzung blockiert Tag-Pushes. Bitte
in GitHub von Hand auf Commit `99a9da8` anlegen.

## Ergebnis (Stand v451)

| Messgröße         | vorher  | nachher                                          |
| ----------------- | ------- | ------------------------------------------------ |
| Unit-Tests        | 200     | 220                                              |
| Browser-Tests     | 168     | 170                                              |
| Coverage (Zeilen) | –       | Baseline 49,66 % → 54,96 %, CI-Schwelle 54,66 %  |
| Sprachen          | Deutsch | Deutsch, Englisch (ganze App außer Rechtstexten) |

### Phase 1 – i18n

- `core/i18n.js`: `t(key, params)` mit Rückfall auf Deutsch, `setLanguage()` ohne Neuladen,
  `tp_lang` in `localStorage`, `<html lang>`.
- `i18n/de.json` und `i18n/en.json`: 223 Schlüssel, davon 187 statische Texte aus `index.html`.
- Sprachschalter in den Einstellungen.
- `features/todos.js` vollständig extrahiert.
- Inventar und Vorgehen für die übrigen Dateien: [i18n-inventory.md](i18n-inventory.md).
- **Abweichung**: Die statischen Texte bleiben im Markup deutsch und werden beim Wechsel ersetzt.
  Es gibt also keine `data-i18n`-Attribute. Begründung: Der erste Bildaufbau bleibt sofort fertig
  und offline ohne Wörterbuch lesbar, die 170 Browser-Tests mit deutschen Texten bleiben gültig,
  und das Markup musste nicht an 200 Stellen umgebaut werden.
- **Nicht erreicht**: Die Extraktion von `app.js` und der übrigen Feature-Module (rund 1.000–1.500
  Texte) ist offen. Das ist mehrtägige Arbeit, das Inventar zeigt den Plan.

### Phase 2 – Coverage

- `npm run test:coverage` (c8, neue Dev-Abhängigkeit laut Auftrag), Konfiguration in `.c8rc.json`.
  Die Unit-Tests in CI laufen mit Coverage.
- Gemessen werden die Dateien, die die Tests ganz laden: `core/`, Feature-Skripte, `worker/` und
  `scripts/`. **`app.js` zählt nicht mit**, weil die Tests daraus nur einzelne Funktionen ziehen.
  Damit die vm-Ausführung den Dateien zugeordnet wird, gibt es den Helfer `runFiles()`, und
  `loadFeature()` führt Vorspann und Feature getrennt aus.
- Baseline 49,66 %. Nach 13 neuen Unit-Tests (i18n 4, weather 3, reminders 3, transit 3; je Modul
  ein Commit) liegt sie bei 54,96 %. Gate = min(49,66 + 5, 70) = **54,66 %**.

### Phase 3 – Barrierefreiheit

- Seitenmenü: Fokusfalle, Tab und Umschalt+Tab bleiben zwischen Menüknopf und Einträgen.
- Dialoge (alle `showModal()`): Fokus bleibt drin und kehrt zum Auslöser zurück. Ein Browser-Test
  sichert das jetzt ab.
- `aria-busy` beim Laden: Standort, Aktivitätenliste, Neu-laden-Knopf, Kursanzeige. Die
  Kursanzeige ist jetzt `aria-live="polite"`. Bestehend: Sync-Status `aria-live`, Offline-Leiste
  `role=status`, Toasts `status`/`alert`.
- Tastatur: Karte (Leaflet-Tastatursteuerung, Zoom- und Standort-Knöpfe), Filter (Knöpfe),
  Buchungserkennung (Dialog mit Knöpfen) und Sync-Status sind per Tab erreichbar. Geprüft im
  Tastatur-Rundgang aus Runde 1.
- **Offen**: Test mit echtem Screenreader (NVDA, VoiceOver, TalkBack). Das ist hier nicht
  möglich.

### Phase 4 – Lazy Loading: umgesetzt (Stand v471, siehe Runde 3 und Nachtrag `core/lazy.js`)

> Ursprünglich eskaliert. Umgesetzt durch Freigabe in Runde 3: `loadScriptOnce` in `core/lazy.js`,
> pdf.js, Tesseract und ZXing laden erst bei Bedarf mit SRI. Die Vorschläge unten sind der Stand
> der Eskalation und bleiben zur Nachvollziehbarkeit erhalten.

Vorschlag aus der Eskalation:

- (a) **Vorschlag**: Branch `perf/lazy-loading`.
- (b) **Kandidaten**, die heute beim Start geladen werden, aber erst bei Bedarf nötig sind:
  `features/documents.js`, `vault.js`, `bookingread.js`, `extract-prompt.js` (Dokumente und
  Buchungen); `share.js`, `calendar.js`, `splitcosts.js`, `journalplus.js`, `taxicard.js`,
  `emergency.js` (Dialoge bzw. eigene Ansichten). pdf.js, Tesseract und ZXing werden schon jetzt
  erst bei Bedarf geladen.
- (c) **Nötige SW-Änderungen**: Die nachgeladenen Dateien müssen im Precache bleiben (Offline-
  Pflicht). Nur das Laden der Skripte wird verzögert, nicht der Cache. `sw.js` müsste dafür nur
  sicherstellen, dass `import()`- bzw. `<script>`-Nachladen aus dem Cache bedient wird; das
  passiert schon heute. Das Risiko liegt im Startcode, der heute Funktionen der Module beim
  Start erwartet (`DOMContentLoaded`-Handler in acht Modulen).
- (d) **Blockiert**, weil Service Worker und Ladereihenfolge betroffen sind (Regel 7).

### Phase 5 – Abhängigkeiten

- `.github/dependabot.yml`: npm und GitHub Actions, wöchentlich, Label `dependencies`.
- CDN-Bibliotheken siehe Tabelle oben. `scripts/check-cdn.mjs` mit wöchentlichem Workflow
  `cdn-check.yml` liest die URLs aus dem Code und prüft sie.

### Phase 6

Auf Wunsch übersprungen.

## Offene Punkte (Runde 2)

- i18n ist abgeschlossen: `app.js` seit v453, die übrigen Module seit v454, die Rechtstexte seit
  v455 (englische Fassungen als Übersetzung, verbindlich bleibt Deutsch). Siehe
  [i18n-inventory.md](i18n-inventory.md).
- Phase 4 (Lazy Loading) auf eigenem Branch. _(Seit Runde 3 umgesetzt auf `main`, siehe oben.)_
- Coverage für `app.js`: geht erst, wenn Teile in eigene Dateien wandern oder die Tests die ganze
  Datei laden.
- Echter Screenreader-Test.
- Tag `pre-improvements-round2-20261220` von Hand anlegen.
- Findings (Stand Runde 2): F1–F6 offen. **Seit Runde 3 überholt:** F1 teilweise, F2 behoben mit Einschränkungen (siehe [SECURITY_FINDINGS.md](SECURITY_FINDINGS.md)).

# Runde 3 (Auftrag „Restliche Punkte auf main“: F1, F2, Lazy Loading)

## Baseline (vor Runde 3, Stand v462)

- Tests: 229 Unit-Tests, 178 Browser-Tests (E2E); Coverage 55,29 % (Gate 54,66 %).
- `APP_VERSION` (Service-Worker-Cache leitet sich davon ab, es gibt kein `CACHE_VERSION`): v462.
- Backup-Tag `pre-improvements-round3-20261221` lokal gesetzt; das Pushen des Tags schlägt in dieser
  Umgebung fehl (Proxy bricht die Verbindung ab) – bitte bei Bedarf selbst pushen.

## Ergebnis

- **F1 (SRI):** pdf.js, Tesseract.js, ZXing und der pdf.js-Worker sind geschützt (siehe
  `SECURITY_FINDINGS.md`, v463–v466). Ein Commit je Bibliothek, jeweils mit echtem CDN im Browser geprüft.
  Die Annahme „ungepinnt“ aus dem Auftrag traf nicht zu: alle Versionen waren schon exakt gepinnt.
- **Lazy Loading:** war schon umgesetzt (P8): `bookingread.js` selbst ist ein Lazy-Modul, und pdf.js,
  Tesseract und ZXing werden erst in `ocr()`/`loadPdfJs()`/`decodeBarcodes()` per `loadScript()` nachgeladen
  – nicht beim App-Start und nicht in `index.html`. Ein eigenes `core/lazy.js` wäre nur ein Umbenennen
  des einzigen Nutzers; `loadScript(src, integrity)` bekommt die SRI-Hashes aus F1.
  **Offline:** Die Bibliotheken stehen nicht im Precache, sondern kommen über die Cache-Strategie für
  CDN-Hosts im Service Worker (`CDN_HOSTS` in `sw.js`) nach der ersten Nutzung online in den Cache. Offline-Test
  (Netz aus, Seite neu laden, PDF lesen) bestanden. Grenze: Wer ein Feature nie online benutzt hat, hat es
  offline nicht. Alles in den Precache zu legen hieße rund 20 MB mehr bei jeder Installation (Tesseract) –
  bewusst nicht gemacht; Service Worker unverändert.
- **F2 (API-Schlüssel):** nach Freigabe des Menschen umgesetzt (v467 Modul + Tests, v468 Einbindung): verschlüsselt mit nicht exportierbarem IndexedDB-Schlüssel statt Vault; Einschränkungen in `SECURITY_FINDINGS.md`.
- **Abschluss:** 236 Unit-Tests (vorher 229), 178 Browser-Tests, alle CI-Läufe grün. Versionen v463–v468.

## Nachtrag: `core/lazy.js` (v471)

`loadScriptOnce(url, integrity)` in `Trip-Planer/core/lazy.js` ist jetzt der eine Weg, Bibliotheken bei Bedarf
zu laden (`loadScript` in `features/bookingread.js` ruft ihn auf): `<script>` mit SRI und `crossorigin`, ein Promise
je Adresse (mehrfacher Aufruf lädt nicht doppelt), bei Fehler wird der Eintrag verworfen, damit ein späterer
Versuch (z. B. wieder online) neu lädt. `core/lazy.js` steht im Precache. Die Bibliotheken selbst (pdf.js,
Tesseract, ZXing) bleiben nicht im Precache, sondern kommen nach der ersten Online-Nutzung aus dem
Laufzeit-Cache des Service Workers; sie ins Precache zu legen hieße fremde Hosts bei der Installation
anzufragen und rund 20 MB ohne SRI zu laden, das ist bewusst nicht umgesetzt (siehe `SECURITY_FINDINGS.md`,
F1-Restrisiko, Option b). Tests: `tests/lazy.test.mjs`. Mit echter CSP im Browser geprüft: PDF, Barcode und
OCR laufen, fremde Pakete bleiben blockiert.
