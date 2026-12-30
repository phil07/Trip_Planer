# i18n-Inventar

Stand: v504 (Deutsch, Englisch, Japanisch). Sprachdateien: `Trip-Planer/i18n/de.json`, `en.json` und
`ja.json`, verschachtelte Schlüssel. Laufzeit: `Trip-Planer/core/i18n.js`.

## So funktioniert es

- `t('bereich.schluessel', { name: … })` liefert den Text der aktiven Sprache. Fehlt er dort, kommt
  der deutsche Text, fehlt auch der, der Schlüssel selbst. Platzhalter schreibt man als `{name}`.
- `boot.js` legt die Sprache beim ersten Start fest: Neue Nutzer bekommen Englisch, wer schon App-Daten auf dem
  Gerät hat, behält Deutsch. Die Wahl liegt in `localStorage` unter `tp_lang`, `<html lang>` wird gesetzt.
- Deutsch bleibt die Ausgangssprache im Code und der Rückfall für fehlende Texte.
- Sprachwechsel in den Einstellungen (Abschnitt „Sprache“) wirkt sofort, ohne Neuladen. Danach
  kommt das Ereignis `tp:langchange`, auf das dynamische Ansichten neu zeichnen.
- **Statisches HTML** (`index.html`) bleibt im Markup deutsch. Dadurch steht der erste Bildaufbau
  sofort und ist auch offline ohne Wörterbuch lesbar. Unter `html.*` stehen genau diese Texte. Beim
  Wechsel ersetzt `applyI18n()` passende Textknoten sowie `placeholder`, `aria-label`, `title`
  und `alt`. Elemente mit `translate="no"` bleiben unverändert, z. B. die Sprachknöpfe selbst.
- **Dynamische Texte** (per JavaScript erzeugt) holen ihren Text über `t()`. Module mit eigenem
  Aufbau warten auf `i18nReady`, damit kein Schlüssel kurz sichtbar wird.
- Tests: `tests/i18n.test.mjs`. Er prüft, dass alle Sprachen dieselben Schlüssel und Platzhalter haben und
  dass jeder `html.*`-Text so in `index.html` steht. Außerdem testet er Rückfall, Platzhalter und
  den Wechsel im DOM. Der Browser-Test „Sprache: …“ schaltet in der echten App um.

## Stand der Extraktion

| Bereich                                                          | Schlüssel | Status                                                                              |
| ---------------------------------------------------------------- | --------: | ----------------------------------------------------------------------------------- |
| `index.html` (statisch)                                          |       187 | erledigt (`html.*`)                                                                 |
| `app.js` inkl. Sprachschalter                                    |       581 | erledigt (`app.*`), Ausnahmen siehe unten                                           |
| `features/todos.js`                                              |        32 | erledigt (`todos.*`)                                                                |
| `sync.js`                                                        |        51 | erledigt (`sync.*`)                                                                 |
| `pwa.js`                                                         |        28 | erledigt (`pwa.*`)                                                                  |
| `features/emergency.js`                                          |        61 | erledigt (`emergency.*`), Notfall-Sätze bleiben deutsch                             |
| `features/bookingread.js`                                        |        57 | erledigt (`bookingread.*`)                                                          |
| `features/documents.js`                                          |        71 | erledigt (`documents.*`)                                                            |
| `features/share.js`                                              |        50 | erledigt (`share.*`)                                                                |
| `features/vault.js`                                              |        30 | erledigt (`vault.*`)                                                                |
| `features/journalplus.js`                                        |        41 | erledigt (`journalplus.*`)                                                          |
| `features/offline.js`                                            |        59 | erledigt (`offline.*`)                                                              |
| `features/transit.js`                                            |        86 | erledigt (`transit.*`)                                                              |
| `features/taxicard.js`                                           |        25 | erledigt (`taxicard.*`), Taxi-Satz bleibt deutsch                                   |
| `features/reminders.js`                                          |        35 | erledigt (`reminders.*`)                                                            |
| `features/weather.js`                                            |        30 | erledigt (`weather.*`)                                                              |
| `features/calendar.js`                                           |        21 | erledigt (`calendar.*`)                                                             |
| `features/splitcosts.js`                                         |        32 | erledigt (`splitcosts.*`)                                                           |
| `features/openinghours.js`                                       |        29 | erledigt (`openinghours.*`)                                                         |
| `features/poisheet.js`                                           |        21 | erledigt (`poisheet.*`)                                                             |
| `features/actsources.js`                                         |         – | **nicht übersetzen** – Prompts und Fakten für die KI                                |
| `features/extract-prompt.js`                                     |         – | **nicht übersetzen** – Prompt für die KI, kein UI-Text                              |
| `datenschutz.html`, `impressum.html`, `nutzungsbedingungen.html` |         – | englisch als `privacy.html`, `legal-notice.html`, `terms.html`, japanisch mit `-ja` |

## Vorgehen für neue Texte

1. Eine Datei pro Commit. Texte unter einem eigenen Bereich in **alle drei** JSON-Dateien eintragen
   (z. B. `sync.*`) und im Code `t('sync.…')` verwenden.
2. Bei Aufbau beim Start erst nach `i18nReady` zeichnen und auf `tp:langchange` neu zeichnen.
3. Tests, die deutsche Texte prüfen, laufen weiter, weil sie mit vorhandenen Daten starten und damit Deutsch behalten. Unit-Tests, die
   Code ohne Wörterbuch in der vm laden, müssen die Wörterbücher in `i18nDicts` setzen (siehe
   `tests/i18n.test.mjs`).
4. Datum, Zahlen und Beträge folgen der Sprache (`uiLocale()`, `fmtDec()`, `quoted()` in `core/i18n.js`;
   Englisch = `en-GB`, Japanisch = `ja-JP`).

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

## Module: Technik und Ausnahmen

- Schlüssel: `<modul>.<Abschnitt>.<Text>`, z. B. `documents.reisedokumente.dokumentGespeichert`.
  Kurze gemeinsame Texte liegen unter `<modul>.misc.*`.
- Ein Test prüft, dass jeder `'<modul>.…'`-Schlüssel in `sync.js`, `pwa.js` und den
  Feature-Modulen in `de.json` steht.
- Module zeichnen beim Sprachwechsel nicht selbst neu. Was beim Öffnen gebaut wird, kommt in der
  aktiven Sprache. Ein Dialog, der in dieser Sitzung schon offen war, kann bis zum nächsten Start
  in der alten Sprache bleiben. Listen, die beim Laden entstehen (Wochentage, Hinweise), halten
  deshalb nur Schlüssel und übersetzen erst bei der Anzeige.
- `pwa.js` läuft vor `core/i18n.js`. Texte aus dem Update-Hinweis beim Start werden deshalb erst
  nach `DOMContentLoaded` gebaut.
- Verkehrsmittel werden deutsch gespeichert (`Flug`, `Zug` …). Für die Anzeige übersetzt sie
  `transportModeText()` in `app.js`. Vergleiche laufen immer gegen den deutschen Wert.
- **Bleibt bewusst deutsch**, weil es Daten oder Vorlage für eine Übersetzung ist:
  - Notfall-Sätze, Allergene und Ausweis-Felder in `emergency.js`: Sie sind die Quelle für die
    Maschinenübersetzung (Cache `tp_emsent_*`);
  - der Taxi-Satz „Bitte bringen Sie mich zu dieser Adresse.“ (ebenfalls Übersetzungsquelle);
  - Städte-, Flughafen- und Erkennungsmuster in `bookingread.js`, gespeicherte Notizen wie
    „Rückgabe: … Uhr“;
  - Standardnamen gespeicherter Daten („Reise“, „Geteilte Reise“, „Dokument“, „Foto“,
    „Buchungsmail“) und Namen automatischer Sicherungen;
  - der ICS-Text im Kalender-Export („Unterkunft:“, „Anreise:“) und der Wert „Ausstehend“;
  - interne Fehlertexte (z. B. „Zu groß“, „Anmeldung abgelaufen“), die verglichen oder nur
    protokolliert werden, und alle Log-Meldungen.

## Rechtstexte

- Die englischen Fassungen sind eigene Seiten: `privacy.html`, `terms.html`, `legal-notice.html`.
  Jede sagt oben, dass nur die deutsche Fassung verbindlich ist, und verlinkt sie. Die deutschen
  Seiten verlinken die englische Fassung.
- Die Links unter „Rechtliches“ in den Einstellungen folgen der Sprache (`updateLegalLinks()` in
  `app.js`). Alle sechs Seiten liegen im Offline-Speicher des Service Workers.
- Wer einen deutschen Rechtstext ändert, ändert die englische Fassung im selben Commit mit. Ein
  Test prüft gleiche Abschnitte und Listenpunkte, den Stand, die Kontaktadresse und die
  gegenseitigen Verweise, aber nicht den Wortlaut.

## Anzeige gespeicherter Werte (v456)

Gespeichert bleiben deutsche Werte (Aktivitätsarten, Kostenkategorien, Küchenarten, Packlisten-Vorgaben,
Sprachführer- und Notfallsätze als Übersetzungsquelle). Angezeigt werden sie über `dataText()` (Schlüssel
`data.*` in de/en.json, Emoji-Präfix bleibt); Unbekanntes erscheint unverändert. Währungs-, Sprach- und
Ländernamen kommen im Englischen aus `Intl.DisplayNames` (`intlName`). Datumsformate folgen `uiLocale()`.
Beschreibungen sind deutsch gespeichert; im Englischen werden sie bei der Anzeige übersetzt (`descToEnglish`, Cache `tp_en_*`, offline bleibt der deutsche Text). Nicht übersetzt: KI-Prompts, Logmeldungen.

Aktivitätsbeschreibungen: Neben dem deutschen `desc` speichert die App `descEn` (Kurzfassung der englischen
Wikipedia, sonst Wikivoyage – keine Übersetzung). Neue Aktivitäten bekommen es beim Anreichern, ältere einmal
nachträglich (`fillEnglishDescs`, `descEnTried`); ohne Treffer greift die Anzeige-Übersetzung. Eigene Texte
(`descEdited`) bleiben unberührt.
