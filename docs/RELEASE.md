# Versionsnummern und Releases

## Regeln (werden in CI erzwungen)

- Die Version steht nur in `Trip-Planer/version.js`: `self.APP_VERSION = 'v426';`
- Format: `v<Zahl>` ohne führende Null (`v1`, `v426`, `v1000`). Alles andere lässt CI scheitern.
- Verglichen wird als Zahl, nicht als Text (`v500` > `v499`, `v1000` > `v999`).
- Ändert ein Push oder Pull Request etwas unter `Trip-Planer/`, `android/`, an `capacitor.config.json`
  oder `scripts/build.mjs`, muss die Version gegenüber dem Basisstand steigen (in der Regel um eins).
  Bei mehreren Commits zählt die Summe aller Änderungen seit der Basis.
- Ein Rückschritt ist nie erlaubt. In Pull Requests muss die Version zusätzlich über der des aktuellen
  Ziel-Branches liegen (sonst wäre die Nummer doppelt vergeben).
- Jede Version wird genau einmal als Release-Tag veröffentlicht.

Prüfung: `node scripts/check-version.mjs --base <commit> [--also-base origin/main] [--check-tag]`,
Tests in `tests/check-version.test.mjs`.

## Workflows

| Workflow              | Wann                                         | Versionsprüfung                                                                                                                                                                                                                                                     |
| --------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test.yml`            | jeder Push auf `main` und jeder Pull Request | Job „Versionsprüfung“, dazu Unit-, Browser- und Android-Debug-Build                                                                                                                                                                                                 |
| `pwa-deploy.yml`      | Push auf `main` (App, Worker)                | vor dem Veröffentlichen; scheitert sie, wird nichts veröffentlicht                                                                                                                                                                                                  |
| `android-release.yml` | Push auf `main`                              | vor dem Build; Tag schon vorhanden + App geändert (oder manuell gestartet) → Fehler statt stillem Überspringen; ohne App-Änderung kein Build, mit Hinweis im Protokoll; nach dem Build wird geprüft, dass `versionName` und `version.js` im APK dem Tag entsprechen |

## Ablauf eines Releases

1. Änderung machen, `APP_VERSION` um eins erhöhen.
2. `npm test` und `npm run build && E2E_ROOT=dist npm run test:e2e` lokal.
3. Push auf `main` (oder Pull Request, dann mergen). PWA und APK werden aus demselben Stand gebaut.
