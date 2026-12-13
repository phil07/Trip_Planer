# Trip Planer – Produktvideo (brag-slim)

**Was:** Installierbare Reise-Web-App – Route, Tagesplan, Budget, Sprachführer und Notfall-Infos in einer App, offline, ohne Konto, für jedes Land.
**Für wen:** Reisende, die ihre Reise in einer App statt in zehn haben wollen – auch im Funkloch.
**Abgrenzung:** Offline zuerst, keine Registrierung, Daten bleiben auf dem Gerät; Sprache, Währung und Notrufnummern folgen dem Reiseland.
**Stärkste Aussage:** „Offline, ohne Konto, für jedes Land.“ (eigene README-Zeile)
**Visueller Hook:** Der echte Start-Countdown „Noch 2 Tage“ riesig im App-Rot.
**Ton:** `app-store` (saubere Funktionskarten, sanfte Slides), weil der Nutzer *alle* Funktionen zeigen will.
**Share-Zeile:** siehe `share-copy.txt`.

## Abweichung von der Standardlänge
Der Nutzer will alle Funktionen sehen, darum 44 s statt 15–25 s: 22 Takte à 4 Schläge bei 120,19 BPM (1 Takt = 1,997 s). Jeder Schnitt liegt auf einem Taktanfang.

## Visuelle Identität
- Farben aus `style.css`: Brand `#D70015`, Hintergrund `#EEF0F3`, Karten `#FFFFFF`, Text `#111318`, Muted `#535865`
- Schrift: Plus Jakarta Sans (wie die App)
- Echte Screenshots der aktuellen App (390×844 @2x) in schlichten Handyrahmen
- Demo-Reise „Japan im Herbst“ aus den E2E-Tests (fiktive Reisende Anna & Ben); die lokale Teilen-Adresse ist überdeckt

## Storyboard (Takte → Sekunden)
| Takt | Zeit | Szene | Text auf dem Bildschirm | Bild |
|---|---|---|---|---|
| 0–2 | 0,0–4,0 | Hook | „Noch 2 Tage“ → „Alles bereit?“ | Start-Screen fliegt ein |
| 2–4 | 4,0–8,0 | Reveal | Icon, „Trip Planer“, „Dein Reiseplaner für unterwegs“, Chips: Offline zuerst · Ohne Konto · Für jedes Land | – |
| 4–6 | 8,0–12,0 | 01 Route & Stationen | Stationen mit Nächten und Unterkunft, Verbindungen je Verkehrsmittel | Karte + Stationen |
| 6–8 | 12,0–16,0 | 02 Tagesplan | Aktivitäten je Tag, Wetter, Kalenderexport | Tagesplan + Aktivitäten |
| 8–10 | 16,0–20,0 | 03 KI-Routen-Assistent | Wünsche eintippen, Route optimieren | Assistent (Tipp auf Button) |
| 10–12 | 20,0–24,0 | 04 Budget & Währung | Ausgaben teilen, Kurse live | Reisekosten + Währungsrechner |
| 12–14 | 24,0–28,0 | 05 Sprachführer & Taxi-Karte | Sätze zum Vorlesen, Adresse groß in Landessprache | Sprachführer + Taxi-Karte |
| 14–16 | 28,0–32,0 | 06 Dokumente, Tagebuch, Packliste | Pass & Tickets offline, Einträge, Packlisten | 3 Handys gefächert |
| 16–18 | 32,0–36,0 | 07 SOS | Notrufnummern des Reiselandes, „110 / 119“ | Notfall-Seite |
| 18–20 | 36,0–40,0 | 08 Und mehr | Mehrere Reisen · Teilen per Link & QR · Google-Drive-Abgleich · Hell & Dunkel | Menü + Teilen + Dunkelmodus |
| 20–22 | 40,0–43,9 | Outro | „Trip Planer – deine Reise. Offline. Ohne Konto.“ + Musik-Credit | Icon |

## Ton
- Musik: „Happy Beats / Business Moves Vol. 1“ (Sascha Ende, ende.app, CC BY 4.0), 120,19 BPM, ab 3,02 s geschnitten, damit Schlag 1 auf Bild 0 liegt; 1,5 s Ausblenden
- Effekte: leiser Klick bei simulierten Taps, weicher Switch auf Szenenwechseln – beides auf dem Beat-Raster, leise unter der Musik
