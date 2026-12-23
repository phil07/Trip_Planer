# Sicherheits-Findings

Ergebnis des Reviews zu [SECURITY.md](SECURITY.md). Hier nur dokumentiert, nicht behoben. Jede
Behebung berührt Verschlüsselung, Service Worker oder die CSP und gehört deshalb auf einen
eigenen Branch mit Review.

Priorität: **Hoch** = zeitnah beheben, **Mittel** = einplanen, **Niedrig** = bei Gelegenheit,
**Info** = bewusste Entscheidung, nur festgehalten.

## Status (Runde 3, v469)

| Finding                         | Priorität | Status                              | Bemerkung                                                                                   |
| ------------------------------- | --------- | ----------------------------------- | ------------------------------------------------------------------------------------------- |
| F1 CDN-Skripte ohne SRI         | Mittel    | behoben (teilweise, v469)           | SRI für pdf.js, Tesseract, ZXing und den pdf.js-Worker; CSP auf exakte Pfade; Rest siehe F1 |
| F2 API-Schlüssel im Klartext    | Mittel    | behoben (mit Einschränkungen, v468) | verschlüsselt mit nicht auslesbarem Schlüssel in IndexedDB; siehe F2                        |
| F3 OAuth-Token in localStorage  | Niedrig   | offen                               |                                                                                             |
| F4 Passwort-Mindestlänge 8      | Niedrig   | behoben (v490)                      | Stärkeanzeige beim Festlegen, keine Pflicht                                                 |
| F5 Iterationszahl nicht gelesen | Niedrig   | behoben (v491)                      | Rundenzahl steht in jeder Datei, alte Dateien bleiben lesbar                                |
| F6 weite img-src/connect-src    | Info      | unverändert                         | bewusste Entscheidung                                                                       |

Runde 2 hat keine neuen Findings ergeben. Die Sprachdateien (`i18n/*.json`) kommen vom eigenen
Origin, enthalten nur Texte und werden per `nodeValue`/`setAttribute` eingesetzt, nie als HTML.
Übersetzungen in Modulen (`t()` in Template-Strings) laufen wie bisher durch `esc()`, wo
Nutzerdaten eingesetzt werden.

## F1 – Fremdskripte von CDNs ohne Integritätsprüfung · Mittel · behoben (teilweise)

**Stand 2026-12-21 (Runde 3, v463–v466).** Inventar (alles in `features/bookingread.js`, geladen erst
beim ersten Bedarf, immer mit exakter Version):

| Datei                                 | Quelle   | Schutz                                                |
| ------------------------------------- | -------- | ----------------------------------------------------- |
| pdf.js 3.11.174 `pdf.min.js`          | cdnjs    | `integrity` (sha384), `crossorigin=anonymous`         |
| pdf.js-Worker `pdf.worker.min.js`     | cdnjs    | `fetch(integrity)` → Blob-Worker (`worker-src blob:`) |
| Tesseract.js 5.1.1 `tesseract.min.js` | jsDelivr | `integrity` (sha384)                                  |
| ZXing 0.21.3 `index.min.js`           | jsDelivr | `integrity` (sha384)                                  |

Die Hashes wurden nicht nur vom Ursprungs-CDN berechnet, sondern gegen eine zweite, unabhängige
Quelle abgeglichen (cdnjs = jsDelivr/pdfjs-dist, jsDelivr = unpkg): jeweils identisch. Im Browser mit dem
echten CDN geprüft: alle drei Bibliotheken laden, ein PDF wird gelesen, ein Test-Bild per OCR erkannt;
ein falscher Hash wird vom Browser blockiert. Offline (nach einmaliger Nutzung) funktioniert pdf.js weiter.

**Weiter offen (Restrisiko):**

- Tesseract lädt nach dem Skript selbst Worker, WASM-Kern und Sprachdaten von jsDelivr – dafür gibt es
  keinen SRI-Schutz (der Hash der Bibliothek schützt nur `tesseract.min.js`).
- pdf.js holt Zeichentabellen und Standardschriften (reine Daten, kein Code) von jsDelivr.
- ~~Die CSP erlaubte ganze CDN-Hosts.~~ **Erledigt (v469):** `script-src` und `worker-src` nennen nur noch
  exakte, versionierte Pfade: `cdnjs…/ajax/libs/pdf.js/3.11.174/`, `jsdelivr…/npm/tesseract.js@5.1.1/`,
  `…/tesseract.js@v5.1.1/` (Worker), `…/tesseract.js-core@v5.1.1/` (WASM-Kern), `…/@zxing/library@0.21.3/`.
  Mit der echten CSP im Browser geprüft (PDF, Barcode, OCR laufen; fremde Pakete von denselben Hosts werden
  blockiert). `tests/csp.test.mjs` prüft, dass jede CDN-Adresse in `bookingread.js` freigegeben ist und kein
  ganzer Host mehr auftaucht. Ein Versionssprung einer Bibliothek braucht Änderungen an `bookingread.js`
  (Adresse + Hash) **und** an `_headers`.
- Rest: Skripte vom selben Pfad bleiben erlaubt (nur mit SRI geladen sind sie geschützt); Tesseracts Worker,
  Kern und Sprachdaten laden ohne SRI. Die gründlichere Lösung bleibt das Selbst-Ausliefern unter
  `Trip-Planer/vendor/` (≈ 20 MB, Service Worker/Precache).

**Empfehlung zum Restrisiko (Entscheidung offen, nicht umgesetzt):**

- (a) **Akzeptieren** und dokumentieren: Die Bibliotheken sind gepinnt, mit SRI geladen und per CSP auf exakte
  Pfade beschränkt. Nicht geschützt sind nur Tesseracts Worker, WASM-Kern und Sprachdaten sowie die
  pdf.js-Daten (Zeichentabellen, Schriften).
- (b) **Selbst ausliefern** unter `Trip-Planer/vendor/` (≈ 20 MB, betrifft Service Worker und Precache):
  schließt die Lücke ganz, erhöht aber Wartungsaufwand und Installationsgröße.
- (c) **CSP auf exakte Pfade:** bereits umgesetzt (v469).
- Empfehlung: (a) zusammen mit (c). Der Nutzen von (b) ist für eine PWA, die ohnehin externe Dienste
  nutzt, begrenzt. Wer das Restrisiko nicht tragen will, wählt (b) als eigenes Vorhaben.

## F2 – API-Schlüssel der Dienste im Klartext in localStorage · Mittel · behoben (mit Einschränkungen)

**Umsetzung 2026-12-21 (Runde 3, v467–v468).** `core/secrets.js`: Die Schlüssel (`tp_google_key_user`,
`tp_mapbox_key_user`, `tp_otm_key_user`, `tp_geoapify_key_user`, `tp_yelp_key_user`, `tp_ta_key`,
`tp_mapillary_token`) liegen als `enc1:`+Base64(IV‖Geheimtext) in `localStorage`, verschlüsselt mit einem
nicht exportierbaren AES-256-GCM-Schlüssel in IndexedDB (`tp_secrets`); der Name des Eintrags ist als
zusätzliche authentifizierte Angabe gebunden. Die Variante über den Vault (Passwort) wurde bewusst nicht
gewählt (siehe Analyse unten). Bestehende Nutzer werden beim Start automatisch umgestellt: verschlüsseln, zur
Kontrolle entschlüsseln, erst dann überschreiben; ein zweiter Start ändert nichts (idempotent). Neue Eingaben
laufen nur noch verschlüsselt. „App zurücksetzen“ löscht auch den Schlüssel in IndexedDB. Unit-Tests
(`tests/secrets.test.mjs`) und im Browser geprüft: Migration, zweiter Start, offline, Zurücksetzen.

**Einschränkungen:**

- Läuft fremder Code in der Seite (XSS), kann er `tpSecrets.get()` aufrufen oder den IndexedDB-Schlüssel zum
  Entschlüsseln benutzen. Geschützt ist der ruhende Speicher (Abbilder von `localStorage`, Sicherungen,
  Auslesen ohne Skriptzugriff), nicht ein Angriff innerhalb der laufenden App. Hauptschutz bleibt die CSP.
- Ohne IndexedDB/WebCrypto (z. B. manche privaten Modi) bleibt der Wert im Klartext, die Konsole warnt einmal.
- Löscht der Browser nur die IndexedDB, aber nicht `localStorage`, ist der Wert unlesbar; die App zeigt
  ihn leer an (Geheimtext bleibt erhalten, Neueintrag überschreibt). Die Schlüssel sind ohnehin nicht Teil von
  Export, Backup, Teilen oder Sync.
- Die ersten Millisekunden nach dem Start sind die Schlüssel noch nicht entschlüsselt; Abfragen warten darauf
  (`directPlaces`, Einstellungen).

Analyse vor der Umsetzung:

**Analyse Runde 3 (2026-12-21), nichts geändert.** Die App liefert selbst keine Schlüssel mit: Orte,
Bewertungen und Fotos laufen über den Worker, dessen Schlüssel als Secrets dort liegen. In `localStorage`
stehen nur Schlüssel, die der Nutzer selbst einträgt: `tp_google_key_user`, `tp_mapbox_key_user`
(Einstellungen → Eigene Schlüssel) sowie ältere `tp_otm_key_user`, `tp_geoapify_key_user`,
`tp_yelp_key_user`, `tp_ta_key`, `tp_mapillary_token` (`app.js`, `SAVED_KEY`, `SOURCE_KEYS`).

Die im Auftrag empfohlene Option (a) „mit dem Vault-Schlüssel verschlüsseln“ passt nicht: Der Vault
(`features/vault.js`) ist optional und passwortbasiert, der Schlüssel entsteht erst nach Entsperren. Die
Schlüssel werden aber beim Start synchron gelesen (`let googleKey = userKey(…)`); Nutzer ohne Vault
bräuchten weiter Klartext, Nutzer mit Vault verlören Karte/Suche bis zum Entsperren. Besser passt die
Variante dieses Findings (nicht exportierbarer AES-GCM-Schlüssel in IndexedDB, wie bei den Dokumenten):
unabhängig vom Passwort, aber das Lesen wird asynchron – Start, Einstellungen, Backup/Wiederherstellung
und Reisewechsel müssten darauf umgestellt werden, mit Migration der Altwerte. Das berührt Verschlüsselung
und Datenmigration und wartet auf eine Entscheidung.

Ursprüngliche Beschreibung:

Google-Places-, Mapbox-, OpenTripMap-, Geoapify- und Yelp-Schlüssel (`tp_*_key`) liegen
unverschlüsselt in `localStorage`. Sie verlassen das Gerät nicht (nicht in Export, Backup, Teilen
oder Sync – per Unit-Test abgesichert), wären aber bei einer XSS-Lücke oder mit physischem Zugriff
auf ein entsperrtes Gerät lesbar. Das widerspricht der Vorgabe „keine Schlüssel im Klartext
speichern“.

Vorschlag: mit einem nicht exportierbaren AES-GCM-Schlüssel aus IndexedDB verschlüsseln (wie die
Dokumente) oder in der Android-App im Keystore ablegen. Zusätzlich die Schlüssel beim Anbieter auf
die App-Domain/Android-Paket beschränken (Hinweis in den Einstellungen).

## F3 – Google-Zugriffstoken in localStorage · Niedrig

`tp_sync_token` liegt rund eine Stunde gültig in `localStorage`. Scope ist nur `drive.appdata`,
die Daten dort sind verschlüsselt – ein gestohlenes Token erlaubt Löschen oder Überschreiben der
Cloud-Kopie, nicht das Lesen.

Vorschlag: Token nur im Arbeitsspeicher halten (Kosten: nach jedem Neustart stille Neuanmeldung).

## F4 – Passwort-Mindestlänge 8 ohne Stärkeprüfung · Niedrig

Wer Zugriff auf das Google-Konto hat, kann den Prüfwert in `tp-vault.json` offline angreifen.
600.000 PBKDF2-Iterationen bremsen das stark, ein schwaches 8-Zeichen-Passwort bleibt trotzdem
angreifbar.

Vorschlag: Hinweis bzw. Stärkeanzeige beim Festlegen (z. B. ab 12 Zeichen oder Passphrase
empfehlen); keine Pflicht, um bestehende Passwörter nicht zu brechen.

**Umgesetzt (v490):** Beim Festlegen eines Passworts (Sync und vollständiges Backup) zeigt der Dialog die
geschätzte Stärke (`strength()` in `vault.js`, ohne Bibliothek, rein auf dem Gerät). Schwache Passwörter
werden nur angemahnt, nicht abgelehnt; bestehende gelten unverändert weiter.

## F5 – Iterationszahl nicht aus der Tresor-Datei gelesen · Niedrig

`tp-vault.json` speichert `iter`, `unlock()` leitet aber immer mit der Konstante `ITER` ab. Eine
spätere Erhöhung von `ITER` würde bestehende Tresore unlesbar machen. Das Backup-Format `TPBK1`
speichert die Iterationszahl gar nicht.

Vorschlag: beim Öffnen `meta.iter` verwenden (Untergrenze 600.000); für Backups ein Format
`TPBK2` mit gespeicherter Iterationszahl, `TPBK1` weiter lesen.

**Umgesetzt (v491):** `unlock()` rechnet mit `meta.iter` (fehlt die Angabe: 600.000). Neue Backups haben das
Format `TPBK2` mit der Rundenzahl im Kopf; Kennung, Rundenzahl und Salt sind über `additionalData` von AES-GCM
mit abgesichert. `TPBK1` bleibt lesbar. Werte unter 600.000 oder über 20 Mio. werden abgelehnt. Die Rundenzahl
selbst ist unverändert, bestehende Tresore und Backups werden nicht umgeschrieben. Echte Dateien der alten
Version liegen als Testdaten in `tests/fixtures/vault/`.

## F6 – Weite Quellen in img-src/connect-src · Info

`img-src` und `connect-src` erlauben `https:`. Bei einer XSS-Lücke könnten Daten an beliebige
Server geschickt werden. Bewusst so gewählt: Fotos und Daten kommen von vielen, auch vom Nutzer
eingetragenen Diensten. Hauptschutz bleibt die strenge `script-src` (siehe F1).
