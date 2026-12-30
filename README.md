<div align="center">

<img src="Trip-Planer/icons/icon-512-v2.png" width="112" alt="Trip Planer"/>

# 🧭 Trip Planer

### Dein Reiseplaner für unterwegs – offline, ohne Konto, für jedes Land

Route, Stationen, Aktivitäten, Tagesplan, Budget, Dokumente und Notfall-Infos in einer installierbaren Web-App – auch als Android-App.

<img src="https://img.shields.io/badge/PWA-installierbar-5A0FC8?style=for-the-badge&logo=pwa&logoColor=white" alt="PWA"/>
<img src="https://img.shields.io/badge/Offline-first-D6001C?style=for-the-badge" alt="Offline first"/>
<img src="https://img.shields.io/badge/Build-keiner-2ea44f?style=for-the-badge" alt="Kein Build"/>
<img src="https://img.shields.io/badge/Cloudflare-Workers-F38020?style=for-the-badge&logo=cloudflare&logoColor=white" alt="Cloudflare Workers"/>
<img src="https://img.shields.io/badge/JavaScript-Vanilla-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black" alt="Vanilla JavaScript"/>
<a href="https://github.com/phil07/Trip_Planer/actions/workflows/test.yml"><img src="https://img.shields.io/github/actions/workflow/status/phil07/Trip_Planer/test.yml?branch=main&style=for-the-badge&label=Tests" alt="Tests"/></a>

**Deutsch** · [English](README.en.md)

[Funktionen](#-funktionen) · [Video](#-produktvideo) · [Schnellstart](#-schnellstart) · [Projektstruktur](#-projektstruktur) · [Deployment](#-deployment) · [Datenschutz](#-datenschutz-und-sicherung)

<br/>

<img src="docs/screenshots/home.jpg" width="140" alt="Start"/>
<img src="docs/screenshots/stationen.jpg" width="140" alt="Stationen"/>
<img src="docs/screenshots/tagesplan.jpg" width="140" alt="Tagesplan"/>
<img src="docs/screenshots/sos.jpg" width="140" alt="SOS"/>

</div>

<br/>

## 🌍 Warum Trip Planer?

Entstanden für eine Japan-Reise, funktioniert Trip Planer inzwischen für **jedes Reiseland**: Sprache, Währung, Notrufnummern und Routenvorschläge folgen dem gewählten Land. Alles läuft im Browser – keine Registrierung, kein Build-Schritt. Die Reise liegt lokal; ein Abgleich über den eigenen Google Drive ist optional. Einmal geladen, steht die App auch ohne Internet zur Verfügung.

|                                    |                                                                                                                                                                                                          |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 📴 **Offline zuerst**              | Service Worker und lokale Speicherung: Plan, Sprachführer und Notfall-Infos funktionieren im Flugmodus                                                                                                   |
| 🔒 **Deine Daten bleiben bei dir** | Lokal im Browser, Dokumente verschlüsselt auf dem Gerät. Optionaler Abgleich nur im versteckten App-Ordner deines Google Drive, mit Sync-Passwort Ende-zu-Ende verschlüsselt. Export und Import als JSON |
| 🌐 **Für jedes Land**              | Sprachführer, Währung, Notrufnummern und Routen passen sich dem Reiseland an                                                                                                                             |
| ⚡ **Ohne Build**                  | Reines HTML, CSS und JavaScript – ein statischer Server genügt                                                                                                                                           |

## ✨ Funktionen

| Funktion                             | Beschreibung                                                                                                                                                                                                                |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Route & Stationen**                | Stationen mit Nächten und Unterkunft, Verbindungen mit Strecke und geschätzter Dauer je Verkehrsmittel, Links zu Fahrplanauskünften, Kartenansicht                                                                          |
| **Buchungen einlesen**               | Bestätigung als PDF oder Foto anhängen – Hotel, Zug/Flug, Abfahrtszeit und Sitz werden erkannt und eingetragen                                                                                                              |
| **Aktivitäten & Essen**              | Sehenswürdigkeiten und Restaurants je Station mit Fotos, Kurzinfos, Öffnungszeiten und Ruhetagen                                                                                                                            |
| **Tagesplan**                        | Gemerkte Aktivitäten je Tag in der kürzesten Reihenfolge, Wetter und Regentag-Hinweis, Vorschläge in der Nähe, Kalenderexport (`.ics`)                                                                                      |
| **KI-Routen-Assistent**              | Routenvorschläge und Optimierung nach deinen Wünschen                                                                                                                                                                       |
| **Notfall-Infos**                    | Notrufnummern des Reiselandes, Notfall-Sätze zum Zeigen, persönlicher Notfall-Ausweis                                                                                                                                       |
| **Naturgefahren**                    | Erdbeben, Stürme, Überschwemmungen, Vulkane und Waldbrände weltweit (USGS, GDACS), in Japan dazu Tsunami-Warnungen (JMA); mit Abstand zu dir und Hinweis auf der Startseite. Nur Information, kein Ersatz für eine Warn-App |
| **Steuererstattung**                 | Einkäufe mit Steuererstattung vormerken (über 40 Länder), Betrag schätzen, Erinnerung zur Ausreise                                                                                                                          |
| **Wege**                             | Zeigt im Tagesplan, wie lange der Weg zum nächsten Punkt dauert; echte Bahn- und Busverbindungen auf Tippen (Transitous), mit Benachrichtigung zur gewählten Verbindung                                                     |
| **Bewertungen**                      | Aktivitäten mit 0 bis 5 Sternen in halben Schritten bewerten; alle Nutzer sehen Schnitt und Anzahl (Datenbank beim eigenen Cloudflare-Worker)                                                                               |
| **Sprachen**                         | Oberfläche auf Deutsch, Englisch und Japanisch, umschaltbar in den Einstellungen; neue Nutzer starten auf Englisch                                                                                                          |
| **Sprachführer & Taxi-Karte**        | Wichtige Sätze mit Vorlesen und Live-Übersetzung, Zieladresse groß in der Landessprache                                                                                                                                     |
| **Budget**                           | Ausgaben erfassen, auf Mitreisende aufteilen, Währungsrechner mit Kursverlauf                                                                                                                                               |
| **Dokumente**                        | Pass, Tickets und Buchungen als Foto oder PDF – offline und verschlüsselt auf dem Gerät                                                                                                                                     |
| **Tagebuch, Packlisten & ToDos**     | Einträge mit Fotos, Ort und Reise-Rückschau; mehrere Packlisten; Aufgaben mit Fälligkeit                                                                                                                                    |
| **Erinnerungen**                     | Hinweis vor Check-out und Stationswechsel, auf Wunsch als Benachrichtigung                                                                                                                                                  |
| **Mehrere Reisen & Teilen**          | Beliebig viele Reisen anlegen, wechseln und einzeln löschen; die aktive Reise per Link oder QR-Code teilen (Kurzlink verschlüsselt, 30 Tage gültig)                                                                         |
| **Google-Drive-Abgleich (optional)** | Reisen im App-Ordner deines Google-Kontos sichern und auf anderen Geräten laden, mit Sync-Passwort verschlüsselt. Gleichzeitige Änderungen werden erkannt, nichts wird stillschweigend überschrieben                        |
| **Export & Import**                  | Backup als JSON oder als vollständiges, mit Passwort verschlüsseltes Backup inklusive Dokumente                                                                                                                             |
| **Hell, Dunkel & Android**           | Helles und dunkles Design; zusätzlich als Android-App ([Anleitung](docs/ANDROID.md))                                                                                                                                        |

<details open>
<summary><b>Alle Menüpunkte im Überblick</b></summary>

Das Menü zeigt alle Ansichten untereinander, ganz unten die Knöpfe „Meine Reisen“ und „Einstellungen“ (dort u. a. Teilen, Backup, Wiederherstellen und Cloud). Reihenfolge der Ansichten wie im Menü: Start, Karte & Route, Stationen, Aktivitäten & Essen, Tagesplan, Währungsrechner, Reisekosten, ToDos, Sprachführer, Dokumente, Tagebuch, Notfall-Infos.

<img src="docs/screenshots/menu.jpg" width="140" alt="Menü"/>

<img src="docs/screenshots/home.jpg" width="140" alt="Start"/>
<img src="docs/screenshots/karte.jpg" width="140" alt="Karte &amp; Route"/>
<img src="docs/screenshots/stationen.jpg" width="140" alt="Stationen"/>
<img src="docs/screenshots/aktivitaeten.jpg" width="140" alt="Aktivitäten &amp; Essen"/>
<img src="docs/screenshots/tagesplan.jpg" width="140" alt="Tagesplan"/>
<img src="docs/screenshots/waehrung.jpg" width="140" alt="Währungsrechner"/>
<img src="docs/screenshots/reisekosten.jpg" width="140" alt="Reisekosten"/>
<img src="docs/screenshots/sprachfuehrer.jpg" width="140" alt="Sprachführer"/>
<img src="docs/screenshots/dokumente.jpg" width="140" alt="Dokumente"/>
<img src="docs/screenshots/tagebuch.jpg" width="140" alt="Tagebuch"/>
<img src="docs/screenshots/sos.jpg" width="140" alt="Notfall-Infos"/>

</details>

## 🎬 Produktvideo

Alle Funktionen in 44 Sekunden – mit echten Screenshots der App. Auf das Bild klicken, um das Video zu öffnen.

<a href="docs/video/produktvideo.mp4"><img src="docs/video/produktvideo.jpg" width="560" alt="Produktvideo Querformat"/></a>
<a href="docs/video/produktvideo-hochformat.mp4"><img src="docs/video/produktvideo-hochformat.jpg" width="158" alt="Produktvideo Hochformat"/></a>

| Fassung                                      | Datei                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Querformat 1920×1080 (YouTube, Website)      | [`produktvideo.mp4`](docs/video/produktvideo.mp4)                                           |
| Hochformat 1080×1920 (Reels, TikTok, Shorts) | [`produktvideo-hochformat.mp4`](docs/video/produktvideo-hochformat.mp4)                     |
| Text zum Teilen · Storyboard                 | [`share-copy.txt`](docs/video/share-copy.txt) · [`storyboard.md`](docs/video/storyboard.md) |

Musik: „Happy Beats / Business Moves Vol. 1“ – Sascha Ende, ende.app ([CC BY 4.0](https://ende.app/en/standard-license)). Die Quellen zum Neu-Erzeugen liegen in [`docs/video/quelle/`](docs/video/quelle/README.md).

## 🚀 Schnellstart

Keine Abhängigkeiten, kein Build. Den App-Ordner über einen lokalen HTTP-Server ausliefern:

```bash
python -m http.server --directory Trip-Planer 8080
```

Anschließend `http://localhost:8080` öffnen. Service Worker und PWA-Installation benötigen HTTP(S) – `file://` genügt nicht.

**Als App installieren:** im Browser-Menü _Installieren_ bzw. _Zum Startbildschirm hinzufügen_ wählen. Nach dem ersten Laden stehen die Grundfunktionen offline zur Verfügung.

## 🧱 Projektstruktur

| Pfad                                                                         | Inhalt                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Trip-Planer/`                                                               | Die App: `index.html`, `app.js`, `style.css`, `sw.js`, `manifest.json`, `version.js`                                                                                                                                                                                                                                |
| `Trip-Planer/features/`                                                      | Funktionsmodule (Wetter, Notfall, Taxi-Karte, Dokumente, Buchungen einlesen, Tresor/Verschlüsselung, Kostenaufteilung, Kalender, Erinnerungen, ToDos …)                                                                                                                                                             |
| `Trip-Planer/sync.js`                                                        | Optionaler Abgleich über Google Drive (Scope `drive.appdata`)                                                                                                                                                                                                                                                       |
| `Trip-Planer/datenschutz.html`, `nutzungsbedingungen.html`, `impressum.html` | Rechtliche Seiten, im App-Design                                                                                                                                                                                                                                                                                    |
| `worker/`                                                                    | Cloudflare-Worker: liefert die App aus, verschlüsselte Kurzlinks fürs Teilen (`/api/share`, KV wird beim Deploy automatisch angelegt), Übersetzung, Buchungen auslesen und Kurzinfos über Workers AI (`/api/translate`, `/api/extract`, `/api/summarize`), vorbereitet Web-Push ([Einrichtung](docs/push-setup.md)) |
| `puter_bridge/`                                                              | Eigener Worker für die zusätzliche KI-Quelle, getrennt von der App ([README](puter_bridge/README.md))                                                                                                                                                                                                               |
| `android/`, `native/`, `capacitor.config.json`                               | Android-App (Capacitor) mit nativer Google-Anmeldung ([Anleitung](docs/ANDROID.md))                                                                                                                                                                                                                                 |
| `.github/workflows/`                                                         | Tests, Deployment der Web-App und Android-Release                                                                                                                                                                                                                                                                   |
| `docs/screenshots/`, `docs/video/`                                           | Screenshots der README und Produktvideo; Aufnahme- und Render-Skripte in `docs/video/quelle/`                                                                                                                                                                                                                       |
| `tests/`                                                                     | Unit-Tests (Kalender, Kostenaufteilung, Datenspeicherung, Reisedaten, Buchungen einlesen, KI-Auslesen, Übersetzung, Aktivitäten-Quellen, Teilen-Worker, PWA/Service Worker, Startseite, Funktionsmodule) und Browser-Tests in `tests/e2e/`                                                                          |
| `wrangler.jsonc`                                                             | Deployment der App als statische Cloudflare-Assets                                                                                                                                                                                                                                                                  |

## ☁️ Deployment

Die App wird als statische Assets über Cloudflare Workers ausgeliefert:

```bash
npx wrangler deploy
```

Der Build verwendet das Verzeichnis `Trip-Planer/` (siehe `wrangler.jsonc`). Die Sicherheits-Header stehen in `Trip-Planer/_headers`.

## 🧪 Tests

```bash
node --test tests/*.test.mjs   # Unit-Tests (schnell, ohne Browser)

npm install                    # einmalig: playwright-core
npm run test:e2e               # Browser-Tests gegen die echte App (Chromium nötig)
```

Die Browser-Tests starten einen lokalen Server, stubben das Netzwerk und prüfen u. a. Menü, Stationen, Tagesplan, Währungsrechner, Länderwechsel mit SOS, Packliste und Einstellungen. Ohne Chromium (`CHROME_PATH` oder `/opt/pw-browsers`) werden sie übersprungen.

## 🔌 Externe Dienste

Die App braucht keinen eigenen Datenserver: Reisedaten liegen auf dem Gerät. Der eigene Cloudflare-Worker liefert die App aus, speichert verschlüsselte Teilen-Kurzlinks und reicht Anfragen an Cloudflare Workers AI weiter. Für aktuelle Inhalte ruft die App bei Bedarf öffentliche Dienste auf; einige nur mit eigenem API-Schlüssel aus den Einstellungen:

| Zweck                     | Dienst                                                                                                                                                                                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Orte und Karten           | OpenStreetMap/Nominatim, Overpass, Esri (Satellitenkarte), OpenFreeMap (Karte auf Englisch/Japanisch), OpenTripMap, Mapbox, Geoapify, Yelp Fusion, Tripadvisor, Google Places, Wikidata (Umkreissuche), [Overture Maps](https://overturemaps.org/) (nur auf Tippen) |
| Wege und Fahrzeiten       | OSRM (Auto), routing.openstreetmap.de (zu Fuß)                                                                                                                                                                                                                      |
| Bahn- und Busverbindungen | [Transitous](https://transitous.org/sources/) (nur auf Tippen)                                                                                                                                                                                                      |
| Fotos und Kurzinfos       | Wikimedia Commons, Wikipedia/Wikidata, OpenStreetMap, Openverse, Mapillary (Straßenansicht), offizielle Websites (Vorschaubild), Esri (Luftbild)                                                                                                                    |
| Wetter                    | Open-Meteo                                                                                                                                                                                                                                                          |
| Wechselkurse              | Frankfurter                                                                                                                                                                                                                                                         |
| Übersetzung               | Google Translate, Cloudflare Workers AI (eigener Worker), MyMemory                                                                                                                                                                                                  |
| KI                        | Pollinations, Puter (über eine eigene Brücke, siehe `puter_bridge/`), Cloudflare Workers AI (Kurzinfos, Buchungen auslesen)                                                                                                                                         |
| Bibliotheken bei Bedarf   | pdf.js, Tesseract.js und ZXing (cdnjs, jsDelivr), Google Fonts                                                                                                                                                                                                      |
| Android-Updates           | GitHub Releases                                                                                                                                                                                                                                                     |
| Optionaler Abgleich       | Google Drive (nur mit deiner Anmeldung)                                                                                                                                                                                                                             |

Es gelten die jeweiligen Datenschutzregeln der Dienste. Ohne Verbindung bleiben gespeicherte Daten und bereits geladene Inhalte nutzbar.

## 🔐 Datenschutz und Sicherung

Reisedaten verbleiben im lokalen Speicher des Browsers. Dokumente sind auf dem Gerät verschlüsselt und nicht Teil des JSON-Backups. Wenn du den Google-Drive-Abgleich einschaltest, wird zusätzlich eine Datei je Reise im versteckten App-Ordner deines Google-Kontos gespeichert; es gibt keinen Server des Entwicklers mit Zugriff darauf. Mit einem Sync-Passwort werden Reisedaten und Dokumente vor dem Hochladen verschlüsselt (AES-256) – ohne Passwort lässt sich die Cloud-Kopie nicht öffnen, es gibt keine Hintertür. Das Löschen von Browserdaten oder das Zurücksetzen des Geräts entfernt die lokalen Daten. Installierte App und Browser-Tab können getrennte Speicher haben. **Exportiere die Reise deshalb regelmäßig** (Menü → Einstellungen → Backup; das vollständige Backup enthält auch die Dokumente) und behandle Exportdateien wie persönliche Reisedokumente.

> Notrufnummern und Notfall-Sätze sind ohne Gewähr; im Zweifel gilt der lokale Notruf.

## Lizenz

Der Quellcode steht unter der [MIT-Lizenz](LICENSE). Nicht darunter fallen Bestandteile Dritter mit eigener Lizenz: die Bibliotheken in `Trip-Planer/vendor/`, die Skills in `.claude/skills/`, die Musik im Video (siehe oben) sowie die Daten und Fotos der angebundenen Dienste.
