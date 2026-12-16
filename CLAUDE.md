# Arbeitsregeln

- **Nur der Branch `main` existiert.** Keine Feature-Branches, keine Pull Requests – direkt auf `main` committen und pushen. Vorher pullen.
- **`Trip-Planer/version.js` (`APP_VERSION`) bei jedem Push auf `main`, der etwas unter `Trip-Planer/` oder `android/`, an `capacitor.config.json` oder `scripts/build.mjs` ändert, um eins erhöhen.** Der Service-Worker-Cache leitet sich davon ab; daran erkennt die installierte App den neuen Stand. CI prüft das (`scripts/check-version.mjs`, Regeln in `docs/RELEASE.md`).
- Antworten und Commit-Nachrichten auf Deutsch.
