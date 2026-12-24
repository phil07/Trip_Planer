// ─── Weitere Quellen für Aktivitäten: Wikidata und Overture Maps (weltweit, ohne Schlüssel) ──
// placeSources.wikidata(lat, lng, km, art): Museen, Gärten, Zoos, Burgen, Onsen … mit Standort im Umkreis. Findet
//   auch, was keinen Artikel in der deutschen oder englischen Wikipedia hat. Läuft bei jeder Station mit.
// placeSources.overture(lat, lng, art): Orte aus dem offenen Overture-Datensatz (Meta, Microsoft, Foursquare),
//   vor allem Restaurants. Bis zu 3 MB je Abfrage, deshalb nur auf „Weitere Aktivitäten laden“.
//   Der Datensatz ist eine einzige große Datei (PMTiles, Format v3): Gelesen werden nur die Stücke rund um den
//   Punkt. Jedes Stück ist eine Vektorkachel (MVT). Beides liest der kleine Leser unten, ohne fremde Bibliothek.
(() => {
  'use strict';
  const SIGHT = '🏯 Sehenswürdigkeit',
    FOOD = '🍣 Restaurant',
    SHOP = '🛍️ Shopping';

  // ── Wikidata ────────────────────────────────────────────────────────
  // Die Suche kennt nur die Art selbst, keine Unterarten – deshalb stehen die häufigen Unterarten mit hier.
  const WD_TYPES = {
    // Museum (Kunst, Geschichte, Heimat, Natur, Technik, Literatur, Gedenkhaus, Freilicht …), Burg, japanische Burg,
    // Schloss, Garten, botanischer Garten, Zoo, Aquarium, Themenpark, Freizeitpark, Onsen, Aussichtsturm, Fest, Park
    [SIGHT]: 'Q33506 Q207694 Q16735822 Q1595639 Q2087181 Q3329412 Q588140 Q17431399 Q10624527 Q1970365 Q2772772 Q756102 Q23413 Q92026 Q751876 Q1107656 Q167346 Q43501 Q2281788 Q2416723 Q194195 Q177380 Q1440300 Q6017969 Q132241 Q22698', // prettier-ignore
    [SHOP]: 'Q11315 Q216107 Q330284', // Einkaufszentrum, Kaufhaus, Markt
  };
  const NOT_PHOTO = /flag|wappen|coat|logo|map|karte|\.svg$/i;
  // Von diesen gibt es viele unbekannte (Stadtteilpark, Burgruine ohne Reste): nur mit mehreren Wikipedia-Artikeln
  const COMMON = /\b(park|castle|fort|burg)\b|jō$/i;
  async function wikidata(lat, lng, km, type) {
    const types = WD_TYPES[type];
    if (!types || lat == null) return [];
    const q = new URLSearchParams({
      action: 'query',
      format: 'json',
      formatversion: '2',
      generator: 'search',
      gsrsearch: `nearcoord:${Math.round(km)}km,${(+lat).toFixed(4)},${(+lng).toFixed(4)} haswbstatement:${types.split(' ').map((t) => 'P31=' + t).join('|')} -haswbstatement:P576 -haswbstatement:P3999`, // prettier-ignore
      gsrlimit: '100',
      gsrsort: 'incoming_links_desc',
      prop: 'coordinates|pageprops|entityterms',
      colimit: 'max',
      ppprop: 'wb-sitelinks|page_image_free',
      wbetterms: 'label',
      wbetlanguage: 'en',
    });
    const url = 'https://www.wikidata.org/w/api.php?' + q;
    let d = await fetchWikiJson(url);
    if (d?.error) {
      // „Search is currently too busy“ kommt vor und ist meist nach kurzer Pause vorbei
      await new Promise((r) => setTimeout(r, 1500));
      d = await fetchWikiJson(url + '&maxlag=5');
      if (d?.error) throw new Error(String(d.error.code || 'Wikidata'));
    }
    return (d?.query?.pages || [])
      .map((p) => {
        const c = p.coordinates?.[0],
          title = p.entityterms?.label?.[0] || '',
          img = p.pageprops?.page_image_free || '',
          links = Number(p.pageprops?.['wb-sitelinks']) || 0;
        if (!c || !title || !isLatinTitle(title)) return null;
        const photo = img && !NOT_PHOTO.test(img);
        // Bekannt genug: Foto und mindestens ein Wikipedia-Artikel (gleich welche Sprache)
        if (!photo || links < (COMMON.test(title) ? 3 : 1)) return null;
        return {
          title,
          lat: c.lat,
          lng: c.lon,
          wikidata: p.title,
          photoUrl: `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(img)}?width=960`,
          known: true,
          minor: links < 5, // erst nach den bekannteren zeigen
        };
      })
      .filter(Boolean);
  }

  // ── Overture Maps ───────────────────────────────────────────────────
  const BUCKET = 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/';
  const MAX_BYTES = 3e6,
    ZOOM = 14,
    MAX_PLACES = 150;
  const dec = new TextDecoder();

  // Protobuf-Leser: Zahlen können größer als 32 Bit sein (Stelle in der 20-GB-Datei), deshalb ohne Bit-Schieben
  class Reader {
    constructor(buf, pos = 0, end = buf.length) {
      this.b = buf;
      this.p = pos;
      this.end = end;
    }
    varint() {
      let v = 0,
        f = 1,
        x;
      do {
        if (this.p >= this.end) throw new Error('Kachel abgeschnitten');
        x = this.b[this.p++];
        v += (x & 127) * f;
        f *= 128;
      } while (x > 127);
      return v;
    }
    // ruft fn(Feld, Art, Unterleser | Zahl) für jedes Feld
    fields(fn) {
      while (this.p < this.end) {
        const t = this.varint(),
          kind = t & 7;
        if (kind === 0) fn(t >> 3, this.varint());
        else if (kind === 2) {
          const n = this.varint(),
            from = this.p;
          if (from + n > this.end) throw new Error('Kachel abgeschnitten');
          this.p = from + n;
          fn(t >> 3, new Reader(this.b, from, from + n));
        } else if (kind === 1 || kind === 5) {
          const n = kind === 1 ? 8 : 4,
            view = new DataView(this.b.buffer, this.b.byteOffset + this.p, n);
          this.p += n;
          fn(t >> 3, kind === 1 ? view.getFloat64(0, true) : view.getFloat32(0, true));
        } else throw new Error('Kachel unlesbar');
      }
    }
    text() {
      return dec.decode(this.b.subarray(this.p, this.end));
    }
  }

  // Nummer einer Kachel im Archiv (Hilbert-Kurve)
  function tileId(z, x, y) {
    let id = (4 ** z - 1) / 3;
    for (let s = 2 ** (z - 1); s >= 1; s /= 2) {
      const rx = x & s ? 1 : 0,
        ry = y & s ? 1 : 0;
      id += s * s * ((3 * rx) ^ ry);
      if (!ry) {
        if (rx) {
          x = s - 1 - (x & (s - 1));
          y = s - 1 - (y & (s - 1));
        }
        [x, y] = [y, x];
      }
    }
    return id;
  }
  function directory(buf) {
    const r = new Reader(buf),
      n = r.varint(),
      list = [];
    let id = 0;
    for (let i = 0; i < n; i++) list.push({ id: (id += r.varint()) });
    for (const e of list) e.run = r.varint();
    for (const e of list) e.len = r.varint();
    list.forEach((e, i) => {
      const o = r.varint();
      e.off = o ? o - 1 : list[i - 1].off + list[i - 1].len;
    });
    return list;
  }
  // Letzter Eintrag mit id <= gesuchter Nummer; run 0 = Verweis auf ein Unterverzeichnis
  function findEntry(list, id) {
    let lo = 0,
      hi = list.length - 1;
    while (lo < hi) {
      const m = Math.ceil((lo + hi) / 2);
      if (list[m].id <= id) lo = m;
      else hi = m - 1;
    }
    const e = list[lo];
    return e && e.id <= id && (!e.run || id < e.id + e.run) ? e : null;
  }
  const gunzip = async (buf) =>
    new Uint8Array(
      await new Response(
        new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip')),
      ).arrayBuffer(),
    );
  async function range(url, off, len) {
    const res = await fetch(url, {
      headers: { range: `bytes=${off}-${off + len - 1}` },
      signal: AbortSignal.timeout(20000),
    });
    // 200 hieße: der Server schickt die ganze 20-GB-Datei
    if (res.status !== 206) {
      res.body?.cancel().catch(() => {});
      throw new Error('http ' + res.status);
    }
    return new Uint8Array(await res.arrayBuffer());
  }
  let archive = null; // { url, root, leaf, data } – einmal je Sitzung
  const leaves = new Map(),
    tiles = new Map();
  async function openArchive() {
    const res = await fetch(BUCKET + '?list-type=2&prefix=tiles/', {
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error('http ' + res.status);
    // Jeden Monat erscheint ein neuer Stand, alte verschwinden: immer den neuesten nehmen
    const key = [...(await res.text()).matchAll(/<Key>(tiles\/[\w.-]+\/places\.pmtiles)<\/Key>/g)].map((m) => m[1]).sort().pop(); // prettier-ignore
    if (!key) throw new Error('kein Stand gefunden');
    const url = BUCKET + key,
      head = await range(url, 0, 16384),
      v = new DataView(head.buffer);
    const num = (at) => Number(v.getBigUint64(at, true));
    if (dec.decode(head.subarray(0, 7)) !== 'PMTiles' || head[7] !== 3 || head[97] !== 2 || head[98] !== 2 || head[99] !== 1) throw new Error('Format unbekannt'); // prettier-ignore
    const root = directory(await gunzip(head.subarray(num(8), num(8) + num(16))));
    return { url, root, leaf: num(40), data: num(56) };
  }
  async function locate(a, id) {
    let list = a.root;
    for (let depth = 0; depth < 4; depth++) {
      const e = findEntry(list, id);
      if (!e || e.run) return e;
      const key = e.off;
      if (!leaves.has(key))
        leaves.set(
          key,
          range(a.url, a.leaf + e.off, e.len)
            .then(gunzip)
            .then(directory),
        );
      list = await leaves.get(key).catch((err) => {
        leaves.delete(key);
        throw err;
      });
    }
    return null;
  }

  const KEEP = ['@name', 'taxonomy', 'confidence', 'operating_status', 'addresses', 'brand'];
  // Kachel → [{ lat, lng, @name, taxonomy … }]
  function readTile(buf, x, y) {
    const out = [],
      N = 2 ** ZOOM;
    new Reader(buf).fields((f, layer) => {
      if (f !== 3) return;
      const keys = [],
        values = [],
        feats = [];
      let extent = 4096;
      layer.fields((g, v) => {
        if (g === 2) feats.push(v);
        else if (g === 3) keys.push(v.text());
        else if (g === 4) values.push(v);
        else if (g === 5) extent = v;
      });
      const value = (r) => {
        let v;
        new Reader(r.b, r.p, r.end).fields((g, w) => (v = g === 1 ? w.text() : w));
        return v;
      };
      for (const feat of feats) {
        const p = {};
        let geo = null;
        feat.fields((g, v) => {
          if (g === 4) geo = v;
          else if (g === 2)
            while (v.p < v.end) {
              const k = keys[v.varint()],
                i = v.varint();
              if (KEEP.includes(k) && values[i]) p[k] = value(values[i]);
            }
        });
        if (!geo) continue;
        geo.varint(); // Befehl „MoveTo“; Orte sind immer einzelne Punkte
        const zig = (n) => (n % 2 ? -(n + 1) / 2 : n / 2);
        const px = (x + zig(geo.varint()) / extent) / N,
          py = (y + zig(geo.varint()) / extent) / N;
        p.lng = px * 360 - 180;
        p.lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * py))) * 180) / Math.PI;
        out.push(p);
      }
    });
    return out;
  }

  // Welche Arten von Orten taugen als Aktivität? Der Datensatz enthält auch Geldautomaten, Baumärkte und Büros.
  const KIND = {
    [FOOD]: {
      yes: /^food_and_drink\/(restaurant|casual_eatery|alcoholic_beverage_venue\/(brewery|beer_garden)|non_alcoholic_beverage_venue\/(coffee_shop|tea_room))|sake_bar/,
      no: /internet_cafe|candy_store|cafeteria|fast_food/,
      min: 0.8,
    },
    [SHOP]: {
      yes: /^shopping\/(.*\/)?(shopping_mall|department_store|souvenir_store|market|farmers_market|flea_market|night_market)$/,
      no: /supermarket/,
      min: 0.9,
    },
    [SIGHT]: {
      yes: /^arts_and_entertainment\/(museum|aquarium|zoo|amusement_park|theme_park|water_park|planetarium)|\/(botanical_garden|zoo|aquarium|castle|palace|hot_springs|observation_deck|lookout)$/,
      no: /petting_zoo/,
      min: 0.9,
    },
  };
  const parse = (s, fallback) => {
    try {
      return JSON.parse(s) ?? fallback;
    } catch (e) {
      return fallback;
    }
  };
  function pick(list, type) {
    const k = KIND[type],
      out = [];
    for (const p of list) {
      const name = String(p['@name'] || '').trim();
      if (!name || name.length > 80 || !(p.confidence >= k.min)) continue;
      if (/closed/.test(p.operating_status || '')) continue;
      const path = parse(p.taxonomy, {}).hierarchy;
      const kind = Array.isArray(path) ? path.join('/') : '';
      if (!k.yes.test(kind) || k.no.test(kind)) continue;
      // Schnellimbiss-Ketten kennt man von zu Hause; Firmen sind keine Läden
      if (p.brand && /burger|chicken_restaurant|donut/.test(kind)) continue;
      if (/\b(ltd|inc|gmbh|llc)\b\.?$|株式会社|有限会社/i.test(name)) continue;
      // Nur in Landesschrift benannte „Museen“ sind hier oft Vereinsräume oder Läden
      if (type === SIGHT && (!isLatinTitle(name) || /\b(caf[eé]|restaurant|shop|store)\b/i.test(name))) continue; // prettier-ignore
      const ad = parse(p.addresses, [])[0] || {};
      out.push({
        title: name,
        lat: p.lat,
        lng: p.lng,
        address: [ad.freeform, ad.locality].filter(Boolean).join(', ').slice(0, 160) || null,
        // „ramen_restaurant“ → Küche Ramen; die allgemeinen Oberbegriffe sagen nichts
        categories:
          type === FOOD
            ? path
                .slice(2)
                .filter(
                  (x) =>
                    !/^(\w+_)?(asian|european|american)_restaurant$|^(coffee_shop|special_diet_restaurant|meat_restaurant)$/.test(
                      x,
                    ) || x === 'american_restaurant',
                )
                .reverse()
                .slice(0, 2)
            : [],
        ...(type === SIGHT ? { known: true, minor: true } : {}),
      });
    }
    return out;
  }
  async function overture(lat, lng, type) {
    if (!KIND[type] || lat == null || typeof DecompressionStream !== 'function') return [];
    archive ??= openArchive().catch((e) => {
      archive = null;
      throw e;
    });
    const a = await archive;
    const N = 2 ** ZOOM,
      rad = (lat * Math.PI) / 180,
      fx = ((lng + 180) / 360) * N,
      fy = ((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * N;
    // Die eigene Kachel und ihre Nachbarn, nächste zuerst, bis die Datenmenge erreicht ist
    const near = [];
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const x = Math.floor(fx) + dx,
          y = Math.floor(fy) + dy;
        if (y >= 0 && y < N)
          near.push({ x: (x + N) % N, y, d: Math.hypot(x + 0.5 - fx, y + 0.5 - fy) });
      }
    near.sort((p, q) => p.d - q.d);
    const jobs = [];
    let bytes = 0;
    for (const t of near) {
      const e = await locate(a, tileId(ZOOM, t.x, t.y));
      if (!e) continue;
      bytes += e.len;
      if (bytes > MAX_BYTES && jobs.length) break;
      const key = t.x + '/' + t.y;
      if (!tiles.has(key)) {
        const run = range(a.url, a.data + e.off, e.len)
          .then(gunzip)
          .then((b) => readTile(b, t.x, t.y));
        tiles.set(key, run);
        run.catch(() => tiles.delete(key));
        if (tiles.size > 12) tiles.delete(tiles.keys().next().value); // Speicher auf dem Handy schonen
      }
      jobs.push(tiles.get(key));
    }
    const done = await Promise.allSettled(jobs);
    if (jobs.length && done.every((r) => r.status === 'rejected')) throw done[0].reason;
    return pick(
      done.flatMap((r) => r.value || []),
      type,
    )
      .map((p) => [distanceKm(lat, lng, p.lat, p.lng), p])
      .sort((p, q) => p[0] - q[0])
      .slice(0, MAX_PLACES)
      .map((p) => p[1]);
  }

  window.placeSources = {
    wikidata,
    overture,
    _test: { tileId, directory, findEntry, readTile, pick },
  };
})();
