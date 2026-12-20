# i18n-Inventar

Stand: v453 (app.js übersetzt). Sprachdateien: `Trip-Planer/i18n/de.json` und
`Trip-Planer/i18n/en.json`, verschachtelte Schlüssel. Laufzeit: `Trip-Planer/core/i18n.js`.

## So funktioniert es

- `t('bereich.schluessel', { name: … })` liefert den Text der aktiven Sprache. Fehlt er dort, kommt
  der deutsche Text, fehlt auch der, der Schlüssel selbst. Platzhalter schreibt man als `{name}`.
- Deutsch ist Standard. Die Wahl liegt in `localStorage` unter `tp_lang`, `<html lang>` wird gesetzt.
- Sprachwechsel in den Einstellungen (Abschnitt „Sprache“) wirkt sofort, ohne Neuladen. Danach
  kommt das Ereignis `tp:langchange`, auf das dynamische Ansichten neu zeichnen.
- **Statisches HTML** (`index.html`) bleibt im Markup deutsch. Dadurch steht der erste Bildaufbau
  sofort und ist auch offline ohne Wörterbuch lesbar. Unter `html.*` stehen genau diese Texte. Beim
  Wechsel ersetzt `applyI18n()` passende Textknoten sowie `placeholder`, `aria-label`, `title`
  und `alt`. Elemente mit `translate="no"` bleiben unverändert, z. B. die Sprachknöpfe selbst.
- **Dynamische Texte** (per JavaScript erzeugt) holen ihren Text über `t()`. Module mit eigenem
  Aufbau warten auf `i18nReady`, damit kein Schlüssel kurz sichtbar wird.
- Tests: `tests/i18n.test.mjs`. Er prüft, dass beide Sprachen dieselben Schlüssel haben und
  dass jeder `html.*`-Text so in `index.html` steht. Außerdem testet er Rückfall, Platzhalter und
  den Wechsel im DOM. Der Browser-Test „Sprache: …“ schaltet in der echten App um.

## Stand der Extraktion

| Bereich                                                          | Texte | Status                                                 |
| ---------------------------------------------------------------- | ----: | ------------------------------------------------------ |
| `index.html` (statisch)                                          |   187 | erledigt (`html.*`)                                    |
| Sprachschalter                                                   |     4 | erledigt (`app.language.*`)                            |
| `features/todos.js`                                              |    32 | erledigt (`todos.*`)                                   |
| `app.js`                                                         |   572 | erledigt (`app.*`), Ausnahmen siehe unten              |
| `features/emergency.js`                                          |   ~63 | offen (japanische Sätze bleiben, nur UI-Texte)         |
| `features/bookingread.js`                                        |   ~46 | offen                                                  |
| `features/documents.js`                                          |   ~45 | offen                                                  |
| `sync.js`                                                        |   ~31 | offen                                                  |
| `features/share.js`                                              |   ~29 | offen                                                  |
| `features/vault.js`                                              |   ~21 | offen                                                  |
| `features/journalplus.js`                                        |   ~21 | offen                                                  |
| `features/offline.js`                                            |   ~16 | offen                                                  |
| `features/transit.js`                                            |   ~15 | offen                                                  |
| `features/taxicard.js`                                           |   ~15 | offen (japanische Adresse bleibt)                      |
| `pwa.js`                                                         |   ~13 | offen                                                  |
| `features/reminders.js`                                          |   ~12 | offen                                                  |
| `features/weather.js`                                            |   ~11 | offen                                                  |
| `features/calendar.js`                                           |   ~11 | offen                                                  |
| `features/splitcosts.js`                                         |   ~10 | offen                                                  |
| `features/openinghours.js`                                       |    ~9 | offen                                                  |
| `features/actsources.js`                                         |    ~8 | offen                                                  |
| `features/poisheet.js`                                           |    ~5 | offen                                                  |
| `features/extract-prompt.js`                                     |   ~12 | **nicht übersetzen** – Prompt für die KI, kein UI-Text |
| `datenschutz.html`, `impressum.html`, `nutzungsbedingungen.html` |     – | offen, rechtliche Texte nur nach Prüfung übersetzen    |

Die mit „~“ markierten Zahlen sind eine Näherung: Zeilen mit einem Text in Anführungszeichen,
der einen Umlaut oder ß enthält. Texte ohne Umlaut fehlen darin, die tatsächliche Zahl liegt
höher (für `app.js` grob geschätzt 1.200–1.500).

## Vorgehen für die offenen Dateien

1. Eine Datei pro Commit. Texte unter einem eigenen Bereich in **beide** JSON-Dateien eintragen
   (z. B. `sync.*`) und im Code `t('sync.…')` verwenden.
2. Bei Aufbau beim Start erst nach `i18nReady` zeichnen und auf `tp:langchange` neu zeichnen.
3. Tests, die deutsche Texte prüfen, laufen weiter, weil Deutsch Standard bleibt. Unit-Tests, die
   Code ohne Wörterbuch in der vm laden, müssen die Wörterbücher in `i18nDicts` setzen (siehe
   `tests/i18n.test.mjs`).
4. Datumsformate: Wochentage und Monatsnamen folgen der Sprache (`uiLocale()` in `app.js`,
   Englisch = `en-GB`). Zahlen, Beträge und rein numerische Daten bleiben deutsch formatiert.

## app.js: Technik und Ausnahmen

- Im Code heißt die Funktion `_t` (Alias von `t`), weil in `app.js` viele lokale Variablen `t`
  heißen. Die Wörterbücher kommen synchron aus `i18n/dicts.js`, generiert mit
  `node scripts/build-i18n.mjs` aus den JSON-Dateien. Ein Test prüft, dass sie zusammenpassen.
- Schlüssel: `app.<Abschnitt>.<Text>`, der Abschnitt stammt aus den `// ─── … ───`-Überschriften.
- Deutsche Pluralendungen (`Tag{p}`) laufen über `app.plural.*`. Im Englischen ist das immer `s`.
- Beim Sprachwechsel zeichnet `app.js` auf `tp:langchange` alle Ansichten und den Seitentitel neu.
- Tests: Jeder `'app.…'`-Schlüssel im Code muss in `de.json` stehen. Deutsch und Englisch müssen
  dieselben Platzhalter haben.
- **Bleibt bewusst deutsch**, weil es Daten sind oder verglichen bzw. gespeichert wird:
  - KI-Prompts;
  - Länder-, Städte- und Sprachnamen;
  - Kategorien von Küche, Verkehrsmittel und Budget;
  - Aktivitätsarten (`Sehenswürdigkeit` …);
  - Sätze des Sprachführers und Vorgaben der Packliste;
  - Namen von Währungen;
  - Log-Meldungen und Stoppwörter.
