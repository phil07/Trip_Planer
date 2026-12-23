# Datensicherung und Reisedokumente

## Drei Wege, die Reise zu sichern

|                                      | Vollständiges Backup (`.tpbackup`)                                       | Nur Reisedaten (`.json`)                               | Google-Drive-Sync                                                  |
| ------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------------------------------ |
| Inhalt                               | **alle Reisen** mit **allen Dokumenten** und **allen Tagebuchfotos**     | nur die aktive Reise, **keine Dokumente, keine Fotos** | Reisedaten und **Dokumente aller Reisen**, **keine Tagebuchfotos** |
| Verschlüsselung                      | ja: PBKDF2-SHA-256 (600 000 Runden) → AES-256-GCM, eigenes Salt je Datei | **nein** (Klartext)                                    | ja, mit dem Sync-Passwort (Tresor)                                 |
| Passwort                             | wird beim Sichern festgelegt                                             | –                                                      | Sync-Passwort                                                      |
| In der App                           | Einstellungen → Backup → „Alles sichern, verschlüsselt“                  | Einstellungen → Backup → „Nur Reisedaten exportieren“  | Einstellungen → Cloud                                              |
| Zählt im Offline-Check als Sicherung | ja                                                                       | nein                                                   | ja, wenn kürzlich erfolgreich                                      |

Der JSON-Export ist ausdrücklich **kein** vollständiges Backup: Die App benennt ihn so („Nur Reisedaten
exportiert – ohne Dokumente, unverschlüsselt“) und der Offline-Check rechnet ihn nicht als Sicherung.

## Vollständiges Backup

- Format 3 (seit v430): wie Format 2, dahinter zusätzlich die **Tagebuchfotos aller Reisen** als
  `[Foto-Pakete …]`. Jedes Paket enthält Bild und Vorschau **unverändert** (gleiche Bytes, MIME-Typ),
  Breite, Höhe, Aufnahmezeitpunkt (`created`), ggf. Dateiname und die SHA-256-Prüfsumme des Bildes. Der Kopf
  enthält `photoCount` und `photoTrips` (Reise je Foto). Welches Foto zu welchem Tagebucheintrag gehört
  (und in welcher Reihenfolge), steht wie bisher in den Reisedaten (`tp_journal`, Eintrag → `photos`).
  Die Fotos liegen im selben verschlüsselten Geheimtext – es entstehen keine Bilddateien neben dem Backup.
  Hinweis: Die App speichert Tagebuchfotos schon beim Hinzufügen verkleinert (max. 1600 px, JPEG); gesichert
  wird genau dieser gespeicherte Stand.
- Verschlüsselter Behälter seit v491: `TPBK2` + Rundenzahl (4 Byte) + Salt (16 Byte) + IV (12 Byte) + Geheimtext.
  Rundenzahl und Salt sind gegen Veränderung gesichert. Der Inhalt ist derselbe wie in Format 2 und 3. Dateien mit
  `TPBK1` (bis v490) lassen sich weiter öffnen. App-Versionen vor v491 kennen `TPBK2` noch nicht und müssen zum
  Wiederherstellen erst aktualisiert werden.
- Format 2 (seit v426): `TPBK1` + Salt (16 Byte) + IV (12 Byte) + AES-GCM-Geheimtext von
  `[Kopflänge][JSON-Kopf][Dokument-Pakete …]`. Der Kopf enthält `trips` (jede Reise mit ihren Daten),
  `docTrips` (Reise je Dokument), `activeTrip` und für ältere App-Versionen weiterhin `data` (aktive Reise).
- Nach dem Erstellen öffnet die App die Datei probehalber mit demselben Passwort und prüft Reisen,
  Dokumente, Anzahl der Tagebucheinträge, Anzahl der Fotos, Inhalt jedes Fotos (SHA-256 und Größe) und alle
  Zuordnungen. Erst dann wird sie gespeichert.
- Fehlende (im Eintrag verknüpft, aber nicht gespeichert) oder beschädigte Fotos werden vor dem Sichern
  gemeldet. Ein solches Backup heißt „Backup erstellt, aber NICHT vollständig“, und der Backup-Status in den
  Einstellungen zeigt „Letztes Backup UNVOLLSTÄNDIG“.
- Dokumente, die sich auf dem Gerät nicht entschlüsseln lassen, werden vor dem Sichern gemeldet
  („… fehlen im Backup“) statt still weggelassen.
- Format 1 (bis v425, nur aktive Reise) und Format 2 (v426–v429, ohne Fotos) lassen sich weiterhin
  wiederherstellen; fehlende Felder gelten als leer, eine Umwandlung der Datei ist nicht nötig.
  Ältere App-Versionen lehnen eine Datei im Format 3 sicher ab („unerwartete Daten“) statt sie halb zu lesen.

## Wiederherstellen (auch auf einem neuen Gerät)

Einstellungen → Backup → „Alles sichern, verschlüsselt“ → „Wiederherstellen“ und die `.tpbackup`-Datei
wählen (die Auswahl erkennt `.json` und `.tpbackup`).

- Falsches Passwort oder veränderte Datei: AES-GCM erkennt beides, es kommt „Falsches Passwort – oder die
  Datei ist beschädigt. Nichts geändert.“ Abgeschnittene oder strukturell kaputte Dateien werden ebenfalls
  abgelehnt; vor dem Schreiben wird jede Reise einzeln geprüft.
- **Es wird nichts gelöscht.** Die aktive Reise wird nur ersetzt, wenn das Backup dieselbe Reise enthält –
  ihr bisheriger Stand ist dann über „Letzten Import rückgängig machen“ zurückholbar. Unbekannte Reisen
  kommen dazu; eine abweichende Reise mit gleicher ID wird als Kopie „(Backup)“ angelegt. Vorhandene
  Dokumente bleiben, die aus dem Backup kommen in die Datenbank ihrer Reise.
- Tagebuchfotos kommen in die Foto-Datenbank ihrer Reise, je Reise in **einer** Transaktion (ganz oder gar
  nicht). Gleiche ID und gleicher Inhalt → übersprungen (kein Duplikat bei wiederholtem Import). Gleiche ID,
  anderer Inhalt → das vorhandene Foto bleibt, das aus dem Backup bekommt eine neue ID, und die Einträge der
  wiederhergestellten Reise werden darauf umgeschrieben. Fotos, deren Prüfsumme nicht passt, werden
  übersprungen und gemeldet („1 von 2 Foto(s) konnten nicht übernommen werden“).
- Wiederholter Import desselben Backups legt keine weiteren Kopien „(Backup)“ an.
- Ist das Gerät noch leer, öffnet die App danach die im Backup aktive Reise.

## Dokumenten-Tresor

- Reisedokumente liegen auf dem Gerät in IndexedDB, je Reise eine eigene Datenbank, verschlüsselt mit
  AES-256-GCM. Der Schlüssel wird beim ersten Speichern erzeugt, ist **nicht exportierbar** und liegt nur
  in dieser Datenbank. Jeder Inhalt bekommt einen eigenen zufälligen IV.
- Der Tresor (`features/vault.js`) ist das Sync-Passwort: Aus ihm entsteht per PBKDF2 der Schlüssel für
  Google Drive. Das Passwort wird nicht gespeichert (mit Fingerabdruck nur im Android-Keystore).
- Ohne Tresor (Sync-Passwort) werden Dokumente **nicht** nach Google Drive übertragen; der Sync-Status
  sagt dann „Dokumente nicht gesichert – Sync-Passwort (Verschlüsselung) fehlt“.

## Google-Drive-Sync

Voraussetzungen: Google-Anmeldung und ein Sync-Passwort (Tresor). Ohne Tresor werden **keine Dokumente**
hochgeladen.

**Alle Reisen.** Jeder Abgleich geht alle Reisen des Geräts durch – auch die nicht geöffneten:

1. Reisen ermitteln (Reiseliste + geöffnete Reise),
2. Dokumente je Reise aus ihrer Datenbank lesen,
3. mit dem zuletzt abgeglichenen Stand (`tp_doc_synced:<Reise>`) und den Dateien in Drive vergleichen,
4. neue/geänderte Dokumente mit dem Sync-Schlüssel verschlüsseln (`tp-doc-<Reise>-<Dokument>.bin`),
5. hochladen bzw. Änderungen aus Drive übernehmen,
6. den Stand **nach jedem einzelnen Dokument** speichern,
7. erst wenn alle Reisen ohne Fehler durchgelaufen sind, gilt der Abgleich als vollständig.

Zusätzlich werden Reisedaten nicht geöffneter Reisen hochgeladen, wenn sie hier neuer sind und sich die
Datei in Drive seit dem letzten Abgleich nicht verändert hat (sonst beim Öffnen der Reise mit der üblichen
Konfliktregel).

**Status** (Einstellungen → Cloud):

- **Vollständig synchronisiert** – Reisedaten und die Dokumente aller Reisen übertragen, mit Zahl der Reisen
  und Dokumente und dem Zeitpunkt des letzten vollständigen Abgleichs,
- **Synchronisierung läuft …**,
- **Ausstehend** – lokale Änderungen oder N Dokumente noch nicht übertragen (z. B. Netz weg, nur WLAN),
- **Fehlgeschlagen** – mit Anzahl und betroffenen Reisen bzw. Fehlertext,
- **Anmeldung abgelaufen**,
- **Sync-Passwort fehlt** – Reisedaten werden abgeglichen, Dokumente nicht,
- **Sync deaktiviert** – Daten liegen nur auf diesem Gerät.

Ein einzelner erfolgreicher Upload macht den Status nicht „vollständig“.

**Netzwerkfehler.** Ratenbegrenzung (429) und Serverfehler (5xx) werden bis zu dreimal mit wachsender Pause
wiederholt (`Retry-After` wird beachtet), Netzabbrüche nur bei Anfragen, die sich gefahrlos wiederholen
lassen. Bleibt ein Dokument hängen, zählt es als ausstehend; der nächste Lauf (automatisch beim Start, beim
Zurückkehren, nach Änderungen, wieder online, sonst alle 10 min) setzt fort und lädt bereits übertragene
Dateien nicht erneut hoch. Wird die App mitten im Abgleich geschlossen, gilt dasselbe.

**Konflikte und Löschungen** (je Dokument, gegen den zuletzt abgeglichenen Stand):

| Lage                                        | Ergebnis                                                                                                            |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| neu hier                                    | hochladen                                                                                                           |
| neu in Drive                                | übernehmen                                                                                                          |
| hier geändert                               | hochladen                                                                                                           |
| in Drive geändert                           | übernehmen                                                                                                          |
| beide geändert                              | dieses Gerät gewinnt (der Inhalt eines Dokuments ist unveränderlich – es geht nur um Titel, Kategorie, Verknüpfung) |
| hier gelöscht, in Drive unverändert         | in Drive löschen                                                                                                    |
| hier gelöscht, in Drive inzwischen geändert | **nicht** löschen, wieder übernehmen                                                                                |
| in Drive gelöscht, hier unverändert         | hier löschen                                                                                                        |
| in Drive gelöscht, hier inzwischen geändert | **nicht** löschen, wieder hochladen                                                                                 |
| Dokumente hier nicht entschlüsselbar        | in Drive wird nichts gelöscht                                                                                       |

## Grenzen

- Tagebuchfotos werden **nicht** nach Google Drive übertragen; gesichert sind sie im vollständigen Backup.
- Backup und Prüfung laufen im Speicher des Geräts. Sehr viele große Dokumente/Fotos (mehrere hundert MB)
  können auf schwachen Geräten an Speichergrenzen stoßen.
- Das Backup-Passwort gibt es nur einmal: ohne Passwort ist die Datei nicht lesbar.

## Android

- `android:allowBackup="false"`, dazu `fullBackupContent` (bis Android 11) und `dataExtractionRules`
  (ab Android 12, Cloud-Sicherung **und** Geräteübertragung): Es werden keine App-Daten über
  Android-Backup oder beim Gerätewechsel übertragen. Für einen Gerätewechsel das vollständige Backup oder
  den Google-Drive-Sync nutzen.
- FileProvider gibt nur `cache/update/` (heruntergeladenes App-Update) und den app-eigenen Ordner
  `Pictures/` (Kamerafoto aus einem Datei-Feld) frei – kein gemeinsamer Speicher, keine Dokumente.
- Beim Start werden liegengebliebene Kamerafotos und Update-Dateien gelöscht, die älter als 10 Minuten sind.
