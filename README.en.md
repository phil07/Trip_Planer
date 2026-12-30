<div align="center">

<img src="Trip-Planer/icons/icon-512-v2.png" width="112" alt="Trip Planer"/>

# 🧭 Trip Planer

### Your travel planner for the road – offline, no account, any country

Route, stops, activities, daily plan, budget, documents, and emergency info in one installable web app – also as an Android app.

<img src="https://img.shields.io/badge/PWA-installable-5A0FC8?style=for-the-badge&logo=pwa&logoColor=white" alt="PWA"/>
<img src="https://img.shields.io/badge/Offline-first-D6001C?style=for-the-badge" alt="Offline first"/>
<img src="https://img.shields.io/badge/Build-none-2ea44f?style=for-the-badge" alt="No build"/>
<img src="https://img.shields.io/badge/Cloudflare-Workers-F38020?style=for-the-badge&logo=cloudflare&logoColor=white" alt="Cloudflare Workers"/>
<img src="https://img.shields.io/badge/JavaScript-Vanilla-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black" alt="Vanilla JavaScript"/>
<a href="https://github.com/phil07/Trip_Planer/actions/workflows/test.yml"><img src="https://img.shields.io/github/actions/workflow/status/phil07/Trip_Planer/test.yml?branch=main&style=for-the-badge&label=Tests" alt="Tests"/></a>

[Deutsch](README.md) · **English**

[Features](#-features) · [Video](#-product-video) · [Quick start](#-quick-start) · [Project structure](#-project-structure) · [Deployment](#-deployment) · [Privacy](#-privacy-and-backup)

<br/>

<img src="docs/screenshots/home.jpg" width="140" alt="Start"/>
<img src="docs/screenshots/stationen.jpg" width="140" alt="Stationen"/>
<img src="docs/screenshots/tagesplan.jpg" width="140" alt="Tagesplan"/>
<img src="docs/screenshots/sos.jpg" width="140" alt="SOS"/>

</div>

<br/>

## 🌍 Why Trip Planer?

Built for a trip to Japan, Trip Planer now works for **any destination**: language, currency, emergency numbers, and route suggestions follow the selected country. Everything runs in the browser – no sign-up, no build step. Trips are stored locally; syncing with your own Google Drive is optional. Once loaded, the app stays available without internet.

|                                 |                                                                                                                                                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 📴 **Offline first**            | Service worker and local storage: plan, phrase guide, and emergency info work in airplane mode                                                                                                        |
| 🔒 **Your data stays with you** | Stored locally in the browser, documents encrypted on the device. Optional sync only in the hidden app folder of your Google Drive, end-to-end encrypted with a sync password. JSON export and import |
| 🌐 **Any country**              | Phrase guide, currency, emergency numbers, and routes adapt to the destination                                                                                                                        |
| ⚡ **No build**                 | Plain HTML, CSS, and JavaScript – a static server is enough                                                                                                                                           |

## ✨ Features

| Feature                             | Description                                                                                                                                                                                                                            |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Route & stops**                   | Stops with nights and lodging, connections with distance and estimated duration per transport mode, links to timetable services, map view                                                                                              |
| **Read bookings**                   | Attach a confirmation as PDF or photo – hotel, train/flight, departure time, and seat are recognized and filled in                                                                                                                     |
| **Activities & food**               | Sights and restaurants per stop with photos, short info, opening hours, and closing days                                                                                                                                               |
| **Daily plan**                      | Saved activities per day with time, weather and rainy-day hint, nearby suggestions, calendar export (`.ics`)                                                                                                                           |
| **AI route assistant**              | Route suggestions and optimization to your wishes                                                                                                                                                                                      |
| **Emergency info**                  | Emergency numbers of the destination, phrases to show, personal emergency card                                                                                                                                                         |
| **Natural hazards**                 | Earthquakes, storms, floods, volcanoes and wildfires worldwide (USGS, GDACS), plus tsunami warnings in Japan (JMA); with the distance to you and a notice on the home screen. For information only, not a substitute for a warning app |
| **Tax refund**                      | Mark tax-refund purchases (more than 40 countries), estimate the amount, reminder on departure                                                                                                                                         |
| **Time to leave**                   | Shows when to set off for each item in the day plan, with a notification; real train and bus connections on tap (Transitous)                                                                                                           |
| **Ratings**                         | Rate activities from 0 to 5 stars in half steps; all users see average and count (database at the app’s own Cloudflare Worker)                                                                                                         |
| **Phrase guide & taxi card**        | Key phrases with read-aloud and live translation, destination address in large local script                                                                                                                                            |
| **Budget**                          | Track expenses, split among travelers, currency converter with rate history                                                                                                                                                            |
| **Documents**                       | Passport, tickets, and bookings as photo or PDF – offline and encrypted on the device                                                                                                                                                  |
| **Journal, packing lists & to-dos** | Entries with photos, location, and trip review; multiple packing lists; tasks with due dates                                                                                                                                           |
| **Reminders**                       | Heads-up before check-out and changing stops, optionally as a notification                                                                                                                                                             |
| **Multiple trips & sharing**        | Create, switch, and delete any number of trips; share the active trip via link or QR code (short link encrypted, valid for 30 days)                                                                                                    |
| **Google Drive sync (optional)**    | Back up trips to the app folder of your Google account and load them on other devices, encrypted with a sync password. Simultaneous changes are detected, nothing is overwritten silently                                              |
| **Export & import**                 | JSON backup or a full, password-encrypted backup including documents                                                                                                                                                                   |
| **Light, dark & Android**           | Light and dark theme; also available as an Android app ([guide](docs/ANDROID.md), German)                                                                                                                                              |

<details open>
<summary><b>All menu items at a glance</b></summary>

The menu lists all views one below another, with the “My trips” and “Settings” buttons at the bottom (settings include sharing, backup, restore and cloud). Views in menu order: Home, Map & route, Stops, Activities & food, Daily plan, Currency converter, Trip costs, To-dos, Phrase guide, Documents, Journal, Emergency info.

<img src="docs/screenshots/menu.jpg" width="140" alt="Menu"/>

<img src="docs/screenshots/home.jpg" width="140" alt="Home"/>
<img src="docs/screenshots/karte.jpg" width="140" alt="Map &amp; route"/>
<img src="docs/screenshots/stationen.jpg" width="140" alt="Stops"/>
<img src="docs/screenshots/aktivitaeten.jpg" width="140" alt="Activities &amp; food"/>
<img src="docs/screenshots/tagesplan.jpg" width="140" alt="Daily plan"/>
<img src="docs/screenshots/waehrung.jpg" width="140" alt="Currency converter"/>
<img src="docs/screenshots/reisekosten.jpg" width="140" alt="Trip costs"/>
<img src="docs/screenshots/sprachfuehrer.jpg" width="140" alt="Phrase guide"/>
<img src="docs/screenshots/dokumente.jpg" width="140" alt="Documents"/>
<img src="docs/screenshots/tagebuch.jpg" width="140" alt="Journal"/>
<img src="docs/screenshots/sos.jpg" width="140" alt="Emergency info"/>

</details>

## 🎬 Product video

Every feature in 44 seconds, made from real screenshots of the app (German UI). Click the image to open the video.

<a href="docs/video/produktvideo.mp4"><img src="docs/video/produktvideo.jpg" width="560" alt="Product video landscape"/></a>
<a href="docs/video/produktvideo-hochformat.mp4"><img src="docs/video/produktvideo-hochformat.jpg" width="158" alt="Product video portrait"/></a>

| Version                                    | File                                                                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Landscape 1920×1080 (YouTube, website)     | [`produktvideo.mp4`](docs/video/produktvideo.mp4)                                           |
| Portrait 1080×1920 (Reels, TikTok, Shorts) | [`produktvideo-hochformat.mp4`](docs/video/produktvideo-hochformat.mp4)                     |
| Share text · storyboard (German)           | [`share-copy.txt`](docs/video/share-copy.txt) · [`storyboard.md`](docs/video/storyboard.md) |

Music: “Happy Beats / Business Moves Vol. 1” – Sascha Ende, ende.app ([CC BY 4.0](https://ende.app/en/standard-license)). The sources for re-rendering are in [`docs/video/quelle/`](docs/video/quelle/README.md).

## 🚀 Quick start

No dependencies, no build. Serve the app folder with a local HTTP server:

```bash
python -m http.server --directory Trip-Planer 8080
```

Then open `http://localhost:8080`. Service workers and PWA installation require HTTP(S) – `file://` is not enough.

**Install as an app:** use _Install_ or _Add to Home Screen_ in the browser menu. After the first load, the core features work offline.

## 🧱 Project structure

| Path                                                                         | Contents                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Trip-Planer/`                                                               | The app: `index.html`, `app.js`, `style.css`, `sw.js`, `manifest.json`, `version.js`                                                                                                                                                                                                                         |
| `Trip-Planer/features/`                                                      | Feature modules (weather, emergency, taxi card, documents, booking reader, vault/encryption, cost splitting, calendar, reminders, to-dos …)                                                                                                                                                                  |
| `Trip-Planer/sync.js`                                                        | Optional sync via Google Drive (scope `drive.appdata`)                                                                                                                                                                                                                                                       |
| `Trip-Planer/datenschutz.html`, `nutzungsbedingungen.html`, `impressum.html` | Legal pages (German), in app design                                                                                                                                                                                                                                                                          |
| `worker/`                                                                    | Cloudflare Worker: serves the app, encrypted short links for sharing (`/api/share`, KV is created automatically on deploy), translation, booking extraction, and short info via Workers AI (`/api/translate`, `/api/extract`, `/api/summarize`), prepared for web push ([setup](docs/push-setup.md), German) |
| `puter_bridge/`                                                              | Separate worker for the additional AI source, isolated from the app ([README](puter_bridge/README.md))                                                                                                                                                                                                       |
| `android/`, `native/`, `capacitor.config.json`                               | Android app (Capacitor) with native Google sign-in ([guide](docs/ANDROID.md), German)                                                                                                                                                                                                                        |
| `.github/workflows/`                                                         | Tests, web app deployment, and Android release                                                                                                                                                                                                                                                               |
| `docs/screenshots/`, `docs/video/`                                           | README screenshots and product video; capture and render scripts in `docs/video/quelle/`                                                                                                                                                                                                                     |
| `tests/`                                                                     | Unit tests (calendar, cost splitting, data storage, trip data, booking reader, AI extraction, translation, activity sources, share worker, PWA/service worker, home screen, feature modules) and browser tests in `tests/e2e/`                                                                               |
| `wrangler.jsonc`                                                             | Deployment of the app as static Cloudflare assets                                                                                                                                                                                                                                                            |

## ☁️ Deployment

The app is served as static assets through Cloudflare Workers:

```bash
npx wrangler deploy
```

The build uses the `Trip-Planer/` directory (see `wrangler.jsonc`). Security headers are defined in `Trip-Planer/_headers`.

## 🧪 Tests

```bash
node --test tests/*.test.mjs   # unit tests (fast, no browser)

npm install                    # once: playwright-core
npm run test:e2e               # browser tests against the real app (needs Chromium)
```

The browser tests start a local server, stub the network, and cover menu, stops, daily plan, currency converter, country change with SOS, packing list, and settings. Without Chromium (`CHROME_PATH` or `/opt/pw-browsers`) they are skipped.

## 🔌 External services

The app needs no data server of its own: trip data stays on the device. Its own Cloudflare Worker serves the app, stores encrypted share short links, and forwards requests to Cloudflare Workers AI. For current content the app calls public services on demand; some only with your own API key from the settings:

| Purpose                   | Service                                                                                                                                                                |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Places and maps           | OpenStreetMap/Nominatim, Overpass, Esri (satellite map), OpenFreeMap (map in English/Japanese), OpenTripMap, Mapbox, Geoapify, Yelp Fusion, Tripadvisor, Google Places |
| Routes and travel times   | OSRM (car), routing.openstreetmap.de (walking)                                                                                                                         |
| Train and bus connections | [Transitous](https://transitous.org/sources/) (only on tap)                                                                                                            |
| Photos and short info     | Wikimedia Commons, Wikipedia/Wikidata, Openverse, Mapillary (street view)                                                                                              |
| Weather                   | Open-Meteo                                                                                                                                                             |
| Exchange rates            | Frankfurter                                                                                                                                                            |
| Translation               | Google Translate, Cloudflare Workers AI (own worker), MyMemory                                                                                                         |
| AI                        | Pollinations, Puter (via its own bridge, see `puter_bridge/`), Cloudflare Workers AI (short info, reading bookings)                                                    |
| Libraries on demand       | pdf.js, Tesseract.js, and ZXing (cdnjs, jsDelivr), Google Fonts                                                                                                        |
| Android updates           | GitHub Releases                                                                                                                                                        |
| Optional sync             | Google Drive (only with your sign-in)                                                                                                                                  |

Each service's own privacy terms apply. Without a connection, stored data and already loaded content remain usable.

## 🔐 Privacy and backup

Trip data stays in the browser's local storage. Documents are encrypted on the device and not part of the JSON backup. If you turn on Google Drive sync, one file per trip is additionally stored in the hidden app folder of your Google account; no server of the developer has access to it. With a sync password, trip data and documents are encrypted (AES-256) before upload – without the password the cloud copy cannot be opened, there is no back door. Clearing browser data or resetting the device removes the local data. The installed app and a browser tab may use separate storage. **Export your trip regularly** (menu → settings → backup; the full backup also contains the documents) and treat export files like personal travel documents.

> Emergency numbers and phrases are provided without warranty; when in doubt, use the local emergency number.

## Licence

The source code is available under the [MIT licence](LICENSE). Third-party components keep their own licences: the libraries in `Trip-Planer/vendor/`, the skills in `.claude/skills/`, the music in the video (see above) and the data and photos of the connected services.
