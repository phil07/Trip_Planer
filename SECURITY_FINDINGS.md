# Sicherheits-Findings

Ergebnis des Reviews zu [SECURITY.md](SECURITY.md). Hier nur dokumentiert, nicht behoben. Jede
Behebung berührt Verschlüsselung, Service Worker oder die CSP und gehört deshalb auf einen
eigenen Branch mit Review.

Priorität: **Hoch** = zeitnah beheben, **Mittel** = einplanen, **Niedrig** = bei Gelegenheit,
**Info** = bewusste Entscheidung, nur festgehalten.

## Status (Runde 2, v451)

| Finding                         | Priorität | Status      | Bemerkung                                                                         |
| ------------------------------- | --------- | ----------- | --------------------------------------------------------------------------------- |
| F1 CDN-Skripte ohne SRI         | Mittel    | offen       | Erreichbarkeit wird jetzt wöchentlich geprüft (`cdn-check.yml`), SRI fehlt weiter |
| F2 API-Schlüssel im Klartext    | Mittel    | offen       | berührt Verschlüsselung → eigener Branch                                          |
| F3 OAuth-Token in localStorage  | Niedrig   | offen       |                                                                                   |
| F4 Passwort-Mindestlänge 8      | Niedrig   | offen       | berührt Verschlüsselung                                                           |
| F5 Iterationszahl nicht gelesen | Niedrig   | offen       | berührt Verschlüsselung                                                           |
| F6 weite img-src/connect-src    | Info      | unverändert | bewusste Entscheidung                                                             |

Runde 2 hat keine neuen Findings ergeben. Die Sprachdateien (`i18n/*.json`) kommen vom eigenen
Origin, enthalten nur Texte und werden per `nodeValue`/`setAttribute` eingesetzt, nie als HTML.
Übersetzungen in Modulen (`t()` in Template-Strings) laufen wie bisher durch `esc()`, wo
Nutzerdaten eingesetzt werden.

## F1 – Fremdskripte von CDNs ohne Integritätsprüfung · Mittel

`features/bookingread.js` lädt pdf.js (cdnjs), Tesseract und ZXing (jsDelivr) zur Laufzeit,
ohne Subresource Integrity (`integrity="sha384-…"`). Die CSP erlaubt dazu die **ganzen** Hosts
`https://cdnjs.cloudflare.com` und `https://cdn.jsdelivr.net` in `script-src`.

Risiko: Wird eine Datei auf dem CDN verändert, läuft fremder Code mit vollem Zugriff auf die
entschlüsselten Reisedaten und Dokumente. Zudem könnte ein eingeschleustes Skript-Tag beliebige
Pakete von jsDelivr nachladen und so die CSP umgehen.

Vorschlag: feste Versionen mit SRI laden oder die drei Bibliotheken unter `Trip-Planer/vendor/`
selbst ausliefern; `script-src` danach auf exakte Pfade bzw. `'self'` einschränken.

## F2 – API-Schlüssel der Dienste im Klartext in localStorage · Mittel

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

## F5 – Iterationszahl nicht aus der Tresor-Datei gelesen · Niedrig

`tp-vault.json` speichert `iter`, `unlock()` leitet aber immer mit der Konstante `ITER` ab. Eine
spätere Erhöhung von `ITER` würde bestehende Tresore unlesbar machen. Das Backup-Format `TPBK1`
speichert die Iterationszahl gar nicht.

Vorschlag: beim Öffnen `meta.iter` verwenden (Untergrenze 600.000); für Backups ein Format
`TPBK2` mit gespeicherter Iterationszahl, `TPBK1` weiter lesen.

## F6 – Weite Quellen in img-src/connect-src · Info

`img-src` und `connect-src` erlauben `https:`. Bei einer XSS-Lücke könnten Daten an beliebige
Server geschickt werden. Bewusst so gewählt: Fotos und Daten kommen von vielen, auch vom Nutzer
eingetragenen Diensten. Hauptschutz bleibt die strenge `script-src` (siehe F1).
