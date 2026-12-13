# Quellen des Produktvideos

Die Videos in `docs/video/` werden aus diesen Dateien erzeugt. Alles läuft lokal mit Node, Chromium und ffmpeg.

| Datei | Zweck |
| --- | --- |
| `screenshots.mjs` | Nimmt Screenshots der echten App auf (390×844 @2x, Demo-Reise „Japan im Herbst“ aus den E2E-Tests). Ohne Argumente: die README-Bilder nach `docs/screenshots/` |
| `img/` | Die im Video verwendeten Screenshots (inkl. Zusatzbilder `x-…`: Taxi-Karte, KI-Assistent, Packliste, Teilen, Dunkelmodus) und das App-Icon |
| `index.html` / `index-v.html` | Komposition im Querformat (1920×1080) und Hochformat (1080×1920); jedes Bild ist eine Funktion der Zeit (`render(t)`) |
| `render.mjs` | Rendert die Komposition Bild für Bild (30 fps) und kodiert mit ffmpeg |
| `mix.py` | Mischt Musik und Effekte aus dem `/brag`-Plugin auf dem Beat-Raster zu `mix.wav` |

## Neu erzeugen

```bash
npm install                                         # einmalig: playwright-core
node docs/video/quelle/screenshots.mjs              # README-Screenshots aktualisieren
node docs/video/quelle/screenshots.mjs docs/video/quelle/img home karte stationen aktivitaeten tagesplan waehrung reisekosten sprachfuehrer dokumente tagebuch sos menu x-pack x-taxi x-wizard x-share x-dark

cd docs/video/quelle
node render.mjs video stumm.mp4
HTML=index-v.html VW=1080 VH=1920 node render.mjs video stumm-v.mp4
python3 mix.py <brag-plugin>/skills/brag/assets     # erzeugt mix.wav
```

Danach Ton anlegen und Bild 210 (Titel-Szene) als Poster und erstes Bild einsetzen:

```bash
ffmpeg -i stumm.mp4 -vf "select=eq(n\,210)" -frames:v 1 -q:v 2 ../produktvideo.jpg
ffmpeg -i stumm.mp4 -i ../produktvideo.jpg -i mix.wav -filter_complex \
  "[1:v]scale=1920:1080,format=yuv420p,setsar=1,fps=30[p];[0:v]trim=start_frame=1,setpts=PTS-STARTPTS,setsar=1[r];[p][r]concat=n=2:v=1:a=0[v]" \
  -map "[v]" -map 2:a -c:v libx264 -crf 17 -pix_fmt yuv420p -r 30 -c:a aac -b:a 192k -movflags +faststart ../produktvideo.mp4
```

Für das Hochformat dasselbe mit `stumm-v.mp4`, `scale=1080:1920` und `produktvideo-hochformat.*`.

Hinweis zum Teilen-Screenshot (`img/x-share.jpg`): Die lokale Testadresse im Link-Feld ist überdeckt.

Musik: „Happy Beats / Business Moves Vol. 1“ – Sascha Ende, ende.app (CC BY 4.0). Die Nennung muss beim Veröffentlichen dabeibleiben.
