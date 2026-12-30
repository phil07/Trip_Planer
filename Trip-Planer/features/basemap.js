// ─── STANDARDKARTE AUF ENGLISCH UND JAPANISCH ─────────────────────────────
// Die gewohnten Kartenbilder (openstreetmap.de) sind fest deutsch beschriftet. Für Englisch und Japanisch kommt die
// Karte deshalb von OpenFreeMap (OpenStreetMap-Daten, ohne Schlüssel): Vektorkacheln, die MapLibre auf dem Gerät
// zeichnet und in der App-Sprache beschriftet. MapLibre lädt erst, wenn diese Karte gebraucht wird. Geht etwas nicht
// (kein WebGL, Dienst nicht erreichbar), erscheint die bisherige Karte.
// Offline: Stil, Schriften und MapLibre im Cache MAP_CACHE, Kacheln in VT_CACHE – auch im Service Worker (sw.js).
(function () {
  'use strict';
  const HOST = 'https://tiles.openfreemap.org/';
  const LIB = 'vendor/maplibre-6.23.1/';
  const LIB_FILES = ['maplibre-gl.js', 'maplibre-gl-worker.js', 'leaflet-maplibre-gl.js'];
  const MAP_CACHE = 'trip-planer-map',
    VT_CACHE = 'trip-planer-vtiles',
    VT_MAX = 600; // gepackt im Schnitt rund 200 KB je Kachel → höchstens rund 120 MB
  const STYLE_URL = HOST + 'styles/liberty',
    TILEJSON_URL = HOST + 'planet';
  const ATTRIBUTION =
    '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">&copy; OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">&copy; OpenStreetMap</a>';
  const LOAD_MS = 15000;
  const abs = (p) => new URL(p, document.baseURI).href;
  const native = () => !!window.Capacitor?.isNativePlatform?.();

  // ── Laden und Zwischenspeichern ──
  let broken = false; // Gerät kann die Karte nicht zeichnen: in dieser Sitzung nicht noch einmal versuchen
  function webgl() {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      return !!gl;
    } catch (e) {
      return false;
    }
  }
  const usable = () => getLanguage() !== I18N_DEFAULT && !broken;
  const openCache = async (name) => (window.caches ? caches.open(name) : null);
  async function get(url, ms = 12000) {
    const res = await fetchWithTimeout(url, ms, { mode: 'cors' });
    if (!res.ok) throw new Error('OpenFreeMap: HTTP ' + res.status);
    return res;
  }
  async function store(c, key, res) {
    await c?.put(key, res).catch((e) => window.softErr?.(e));
  }
  // Feste Adressen (Schriften, Symbole): einmal laden, dann aus dem Cache
  async function asset(url) {
    const c = await openCache(MAP_CACHE),
      hit = await c?.match(url);
    if (hit) return hit;
    const res = await get(url);
    await store(c, url, res.clone());
    return res;
  }
  // Kachel-Adressen enthalten das Datum der Kartendaten und wechseln wöchentlich: immer frisch holen, ohne Netz die letzte
  let tileUrlP = null;
  function tileUrl() {
    return (tileUrlP ??= (async () => {
      const c = await openCache(MAP_CACHE);
      let res;
      try {
        res = await get(TILEJSON_URL);
        await store(c, TILEJSON_URL, res.clone());
      } catch (e) {
        res = await c?.match(TILEJSON_URL);
        tileUrlP = null; // beim nächsten Mal wieder versuchen
        if (!res) throw e;
      }
      const url = (await res.json())?.tiles?.[0];
      if (!url?.startsWith(HOST)) throw new Error('OpenFreeMap: Antwort ohne Kacheln');
      return url;
    })().catch((e) => {
      tileUrlP = null;
      throw e;
    }));
  }
  // Kacheln liegen gepackt im Cache (halbe Größe); ohne CompressionStream (ältere Browser) ungepackt
  async function pack(buf) {
    if (!window.CompressionStream) return [buf, {}];
    const s = new Blob([buf]).stream().pipeThrough(new CompressionStream('gzip'));
    return [await new Response(s).arrayBuffer(), { 'x-packed': 'gzip' }];
  }
  const unpack = (res) =>
    res.headers.get('x-packed')
      ? new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
      : res.arrayBuffer();
  const tileCacheKey = (z, x, y) => `${HOST}planet/${z}/${x}/${y}`;
  let puts = 0;
  async function loadTile(z, x, y) {
    const c = await openCache(VT_CACHE),
      key = tileCacheKey(z, x, y),
      hit = await c?.match(key);
    if (hit) return { buf: await unpack(hit), size: 0 };
    const url = (await tileUrl()).replace('{z}', z).replace('{x}', x).replace('{y}', y);
    const buf = await (await get(url)).arrayBuffer();
    const [body, headers] = await pack(buf);
    await store(c, key, new Response(body, { headers }));
    if (c && ++puts % 50 === 0) {
      const keys = await c.keys();
      for (let i = 0; i < keys.length - VT_MAX; i++) await c.delete(keys[i]);
    }
    return { buf, size: body.byteLength };
  }

  // ── Stil: Beschriftung in der App-Sprache, alles über den eigenen Zwischenspeicher ──
  const LABEL = {
    en: [
      'coalesce',
      ['get', 'name:en'],
      ['get', 'name_en'],
      ['get', 'name:latin'],
      ['get', 'name'],
    ],
    ja: ['coalesce', ['get', 'name:ja'], ['get', 'name']],
  };
  let styleP = null;
  function rawStyle() {
    return (styleP ??= (async () => {
      const c = await openCache(MAP_CACHE),
        hit = await c?.match(STYLE_URL);
      const fresh = get(STYLE_URL).then(async (res) => {
        await store(c, STYLE_URL, res.clone());
        return res;
      });
      if (!hit) return (await fresh).json();
      fresh.catch(() => {}); // still erneuern, gilt ab dem nächsten Start
      return hit.json();
    })().catch((e) => {
      styleP = null;
      throw e;
    }));
  }
  function localize(raw, lang) {
    // Fehlt „ref_length“, meldet MapLibre sonst bei jeder Kachel eine Warnung
    const s = JSON.parse(
      JSON.stringify(raw).replaceAll(
        '["get","ref_length"]',
        '["coalesce",["get","ref_length"],99]',
      ),
    );
    const own = (u) => String(u).replace(HOST, 'ofm://');
    s.sources = {
      openmaptiles: { type: 'vector', tiles: ['ofm://planet/{z}/{x}/{y}'], maxzoom: 14 },
    };
    s.layers = s.layers.filter((l) => !l.source || l.source === 'openmaptiles');
    s.glyphs = own(s.glyphs);
    s.sprite = own(s.sprite);
    for (const l of s.layers) {
      const t = l.layout?.['text-field'];
      if (t && JSON.stringify(t).includes('name')) l.layout['text-field'] = LABEL[lang] || LABEL.en;
    }
    return s;
  }

  // ── Störung des Dienstes erkennen ──
  // Kacheln scheitern trotz Netz mehrfach hintereinander: bisherige Karte zeigen. Einzelne Aussetzer zählen nicht.
  let bad = 0; // Fehler seit der letzten aus dem Netz geladenen Kachel
  const live = new Set(); // Rückfall-Funktionen der sichtbaren Karten
  const giveUp = () => [...live].forEach((f) => f(new Error('Kacheln nicht ladbar')));
  async function protocol(params, abort) {
    const path = params.url.slice('ofm://'.length);
    const tile = /^planet\/(\d+)\/(\d+)\/(\d+)$/.exec(path);
    if (tile) {
      try {
        const { buf, size } = await loadTile(tile[1], tile[2], tile[3]);
        if (size) bad = 0;
        return { data: buf };
      } catch (e) {
        if (!abort?.signal?.aborted && navigator.onLine !== false) {
          if (++bad >= 6) giveUp();
          else if (bad === 2) setTimeout(() => bad >= 2 && giveUp(), 3000);
        }
        throw e;
      }
    }
    const res = await asset(HOST + path);
    return { data: params.type === 'json' ? await res.json() : await res.arrayBuffer() };
  }

  let libP = null;
  function loadLib() {
    return (libP ??= (async () => {
      if (!webgl()) {
        broken = true;
        throw new Error('WebGL fehlt');
      }
      const ml = await import(abs(LIB + LIB_FILES[0]));
      ml.setWorkerUrl(abs(LIB + LIB_FILES[1]));
      ml.addProtocol('ofm', protocol);
      window.maplibregl = ml; // erwartet leaflet-maplibre-gl.js
      await loadScript(LIB + LIB_FILES[2]);
      return defineLayer();
    })().catch((e) => {
      libP = null;
      throw e;
    }));
  }
  function defineLayer() {
    return L.MaplibreGL.extend({
      // Wie im Original, aber ohne Fehler, wenn die Karte inzwischen entfernt wurde
      _transitionEnd() {
        L.Util.requestAnimFrame(() => {
          if (!this._map || !this._glMap) return;
          const zoom = this._map.getZoom(),
            center = this._map.getCenter(),
            offset = this._map.latLngToContainerPoint(this._map.getBounds().getNorthWest());
          this._resizeContainer();
          L.DomUtil.setTransform(this._glMap._actualCanvas, offset, 1);
          this._glMap.once('moveend', () => this._map && this._glMap && this._zoomEnd());
          this._glMap.jumpTo({ center, zoom: zoom - 1 });
        });
      },
    });
  }

  // Leaflet-Ebene: lädt im Hintergrund und zeigt bei jedem Fehler die bisherige Karte (raster)
  function layer(raster) {
    const group = L.layerGroup([], { maxZoom: 19 });
    const lang = getLanguage();
    let done = false,
      timer = 0;
    const fallback = (e) => {
      if (done === 'raster' || !group._map) return;
      done = 'raster';
      clearTimeout(timer);
      live.delete(fallback);
      if (e) console.warn('Karte: Rückfall auf openstreetmap.de –', e.message || e);
      group.clearLayers();
      group.addLayer(raster());
    };
    const onAdd = group.onAdd,
      onRemove = group.onRemove;
    group.beforeAdd = (map) => map._addZoomLimit(group); // Zoomgrenze wie bei gewöhnlichen Kacheln
    group.onAdd = function (map) {
      onAdd.call(this, map);
      if (!done) start(map);
    };
    group.onRemove = function (map) {
      onRemove.call(this, map);
      map._removeZoomLimit(group);
      clearTimeout(timer);
      live.delete(fallback);
    };
    async function start(map) {
      timer = setTimeout(() => done || fallback(new Error('Zeitüberschreitung')), LOAD_MS);
      try {
        // Ohne Netz und ohne gespeicherte Kacheln hilft nur die bisherige Karte
        if (navigator.onLine === false && !(await (await openCache(VT_CACHE))?.keys())?.length)
          throw new Error('offline');
        const [Layer, raw] = await Promise.all([loadLib(), rawStyle()]);
        if (done || group._map !== map) return;
        const gl = new Layer({
          style: localize(raw, lang),
          attributionControl: { customAttribution: ATTRIBUTION },
          fadeDuration: 0,
        });
        live.add(fallback);
        group.addLayer(gl);
        done = 'vector';
        clearTimeout(timer);
      } catch (e) {
        fallback(e);
      }
    }
    return group;
  }

  // ── Offline-Check (features/offline.js): was fehlt für die Stationen? ──
  // Eine Vektorkachel deckt eine Zoomstufe mehr ab als ein Kartenbild; ab Stufe 14 vergrößert MapLibre selbst.
  const ZOOM_KM = { 5: 1, 7: 1, 8: 1, 9: 1, 10: 6, 11: 4, 12: 2.5, 13: 1.5, 14: 1.5 };
  // Zeichenbereiche: Latein mit Längenzeichen (ō); japanische Zeichen kommen aus der Schrift des Geräts
  const GLYPHS = ['0-255', '256-511', '512-767', '8192-8447'];
  async function neededAssets() {
    const raw = await rawStyle(),
      out = [TILEJSON_URL, STYLE_URL];
    const fonts = new Set(raw.layers.flatMap((l) => l.layout?.['text-font'] || []));
    for (const f of fonts)
      for (const range of GLYPHS)
        out.push(
          raw.glyphs.replace('{fontstack}', encodeURIComponent(f)).replace('{range}', range),
        );
    const x = devicePixelRatio > 1 ? '@2x' : '';
    out.push(`${raw.sprite}${x}.json`, `${raw.sprite}${x}.png`);
    if (!native()) out.push(...LIB_FILES.map((f) => abs(LIB + f)));
    return out;
  }
  const offline = {
    ZOOM_KM,
    MB_PER_TILE: 0.2,
    key: tileCacheKey,
    // Einträge [Schlüssel, [z,x,y] | null]; null = Stil, Schrift oder Programmdatei
    async missing(tiles) {
      const c = await openCache(VT_CACHE),
        m = await openCache(MAP_CACHE);
      if (!c) return { need: 0, missing: [] };
      const missing = [];
      let assets = [STYLE_URL];
      try {
        assets = await neededAssets();
      } catch (e) {
        window.softErr?.(e); // ohne Netz und ohne Stil: gilt als fehlend
      }
      for (const url of assets) if (!(await m.match(url))) missing.push([url, null]);
      for (const [key, t] of tiles) if (!(await c.match(key))) missing.push([key, t]);
      return { need: tiles.size + assets.length, missing };
    },
    // Regeln des Anbieters: höchstens 3.000 Kacheln und 50 MB je Download, höchstens 4 gleichzeitig.
    // Was darüber liegt, bleibt „fehlend“ und lädt beim nächsten Tippen.
    async download(missing, onProgress) {
      const LIMIT = 3000,
        BYTES = 50 * 1024 * 1024;
      let i = 0,
        n = 0,
        bytes = 0,
        failed = 0;
      const worker = async () => {
        while (i < missing.length && n < LIMIT && bytes < BYTES && navigator.onLine !== false) {
          const [key, t] = missing[i++];
          n++;
          try {
            bytes += t ? (await loadTile(...t)).size : (await (await asset(key)).blob()).size;
          } catch (e) {
            failed++;
          }
          onProgress?.(n, missing.length);
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      return failed + (missing.length - n);
    },
  };
  window.baseMap = { usable, layer, offline, localize };
})();
