# Datensicherung und Reisedokumente

## Drei Wege, die Reise zu sichern

| | Vollständiges Backup (`.tpbackup`) | Nur Reisedaten (`.json`) | Google-Drive-Sync |
|---|---|---|---|
| Inhalt | **alle Reisen** mit **allen Dokumenten** | nur die aktive Reise, **keine Dokumente** | aktive Reise, weitere Reisen, Dokumente der aktiven Reise |
| Verschlüsselung | ja: PBKDF2-SHA-256 (600 000 Runden) → AES-256-GCM, eigenes Salt je Datei | **nein** (Klartext) | ja, mit dem Sync-Passwort (Tresor) |
| Passwort | wird beim Sichern festgelegt | – | Sync-Passwort |
| In der App | Einstellungen → Backup → „Alles sichern, verschlüsselt“ | Einstellungen → Backup → „Nur Reisedaten exportieren“ | Einstellungen → Cloud |
| Zählt im Offline-Check als Sicherung | ja | nein | ja, wenn kürzlich erfolgreich |

Der JSON-Export ist ausdrücklich **kein** vollständiges Backup: Die App benennt ihn so („Nur Reisedaten
exportiert – ohne Dokumente, unverschlüsselt“) und der Offline-Check rechnet ihn nicht als Sicherung.

## Vollständiges Backup

- Format 2 (seit v426): `TPBK1` + Salt (16 Byte) + IV (12 Byte) + AES-GCM-Geheimtext von
  `[Kopflänge][JSON-Kopf][Dokument-Pakete …]`. Der Kopf enthält `trips` (jede Reise mit ihren Daten),
  `docTrips` (Reise je Dokument), `activeTrip` und für ältere App-Versionen weiterhin `data` (aktive Reise).
- Nach dem Erstellen öffnet die App die Datei probehalber mit demselben Passwort und vergleicht Anzahl der
  Reisen und Dokumente. Erst dann wird sie gespeichert.
- Dokumente, die sich auf dem Gerät nicht entschlüsseln lassen, werden vor dem Sichern gemeldet
  („… fehlen im Backup“) statt still weggelassen.
- Format 1 (bis v425, nur aktive Reise) lässt sich weiterhin wiederherstellen.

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

Voraussetzungen: Google-Anmeldung und ein Sync-Passwort (Tresor). Der Status in den Einstellungen zeigt:

- **Synchronisiert** – Zeitpunkt und Dokumentenstand,
- **Ausstehend** – lokale Änderungen noch nicht übertragen, noch nie synchronisiert oder Anmeldung abgelaufen,
- **Fehlgeschlagen** – mit Fehlertext und dem letzten erfolgreichen Abgleich,
- **Sync deaktiviert** – Daten liegen nur auf diesem Gerät.

Dokumente anderer Reisen werden abgeglichen, sobald diese Reise aktiv ist. Für einen vollständigen Stand
aller Reisen auf einmal ist das vollständige Backup gedacht.

## Android

- `android:allowBackup="false"`, dazu `fullBackupContent` (bis Android 11) und `dataExtractionRules`
  (ab Android 12, Cloud-Sicherung **und** Geräteübertragung): Es werden keine App-Daten über
  Android-Backup oder beim Gerätewechsel übertragen. Für einen Gerätewechsel das vollständige Backup oder
  den Google-Drive-Sync nutzen.
- FileProvider gibt nur `cache/update/` (heruntergeladenes App-Update) und den app-eigenen Ordner
  `Pictures/` (Kamerafoto aus einem Datei-Feld) frei – kein gemeinsamer Speicher, keine Dokumente.
- Beim Start werden liegengebliebene Kamerafotos und Update-Dateien gelöscht, die älter als 10 Minuten sind.
