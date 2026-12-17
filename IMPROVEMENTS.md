# Verbesserungen (Auftrag „Schritt-für-Schritt-Verbesserung“)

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

- **Phase 5 (Performance/Lazy Loading)**: nicht begonnen, wie vorgegeben. Vorschlag: Branch
  `perf/lazy-loading`. Feature-Skripte und Bibliotheken werden schon heute teilweise erst bei
  Bedarf geladen (z. B. pdf.js, Tesseract).
- **Sicherheits-Findings F1 und F2** (CDN-Skripte ohne SRI, API-Schlüssel im Klartext in
  `localStorage`) auf eigenem Branch beheben. Sie berühren CSP und Verschlüsselung.
- **Kriterium „`app.js` und `sync.js` unter 400 Zeilen“** nicht erreicht. Die fünf vorgegebenen
  Extraktionen umfassen zusammen rund 180 Zeilen. Für das Ziel müssten Dutzende weitere Module
  entstehen; das gehört auf einen Branch.
- **Screenreader**: automatisiert geprüft (axe-core, Accessibility-Baum). Ein Test mit echtem
  NVDA, VoiceOver oder TalkBack steht aus.
- **Tag `pre-improvements-…`**: muss in GitHub von Hand angelegt werden (siehe Baseline).
