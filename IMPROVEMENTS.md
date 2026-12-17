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
