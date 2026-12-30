// ─── Weitere Quellen für die Kurzinfos von Aktivitäten (weltweit) ──────────
// Sammelt zu einer Aktivität alles, was freie Quellen hergeben, als Quelltext für die
// Zusammenfassung (Puter, sonst Pollinations):
//   1. Wikidata: das passende Objekt (über Wikipedia-Seite, OpenTripMap-Verweis oder Namenssuche
//      mit Koordinaten-Abgleich) – liefert Fakten (Welterbe, Denkmalschutz, Art, Baujahr, Website)
//      und die Artikel in allen Sprachen.
//   2. Wikipedia: Einleitung auf Deutsch, Englisch und in der Landessprache des Orts.
//   3. Wikivoyage (de/en): der Reiseführer-Eintrag zum Ort (Listing in der Stadt- bzw. Bezirksseite).
//   4. OpenStreetMap: Beschreibung, Öffnungszeiten, Eintritt, Website (über die Wikidata-Verknüpfung).
//   5. Google Places: redaktionelle Kurzbeschreibung – nur mit hinterlegtem Schlüssel, wenige pro Sitzung.
// Alles ist optional: fällt eine Quelle aus, zählen die übrigen.
(() => {
  'use strict';
  // Erhöhen, wenn neue Quellen dazukommen → alle Aktivitäten werden neu angereichert.
  // 2: erneut, nachdem gedrosselte Anfragen (429) früher als „nichts gefunden“ galten.
  // 3: dazu deutscher Name aus Wikidata statt Maschinenübersetzung.
  const SRC_VERSION = 4; // 4: längere Kurzinfos (4–5 Sätze)
  const PLACE_KM = 100; // Artikel gleichen Namens: weiter weg ist es ein anderer Ort (Flüsse, Gebirge sind groß)
  const NEAR_KM = 3; // Wikidata-Treffer muss so nah an der Aktivität liegen
  // Landessprache je Land (Wikidata-ID des Staates → Wikipedia-Sprachkürzel)
  const COUNTRY_LANG = {
    Q17: 'ja',
    Q148: 'zh',
    Q865: 'zh',
    Q8646: 'zh',
    Q884: 'ko',
    Q423: 'ko',
    Q869: 'th',
    Q881: 'vi',
    Q252: 'id',
    Q833: 'ms',
    Q928: 'tl',
    Q668: 'hi',
    Q843: 'ur',
    Q902: 'bn',
    Q854: 'si',
    Q837: 'ne',
    Q711: 'mn',
    Q424: 'km',
    Q819: 'lo',
    Q836: 'my',
    Q142: 'fr',
    Q38: 'it',
    Q29: 'es',
    Q45: 'pt',
    Q55: 'nl',
    Q31: 'nl',
    Q41: 'el',
    Q43: 'tr',
    Q159: 'ru',
    Q212: 'uk',
    Q36: 'pl',
    Q213: 'cs',
    Q214: 'sk',
    Q28: 'hu',
    Q218: 'ro',
    Q219: 'bg',
    Q224: 'hr',
    Q403: 'sr',
    Q215: 'sl',
    Q34: 'sv',
    Q20: 'no',
    Q35: 'da',
    Q33: 'fi',
    Q189: 'is',
    Q191: 'et',
    Q211: 'lv',
    Q37: 'lt',
    Q27: 'ga',
    Q801: 'he',
    Q79: 'ar',
    Q851: 'ar',
    Q1028: 'ar',
    Q948: 'ar',
    Q878: 'ar',
    Q810: 'ar',
    Q794: 'fa',
    Q155: 'pt',
    Q96: 'es',
    Q414: 'es',
    Q298: 'es',
    Q739: 'es',
    Q419: 'es',
    Q717: 'es',
    Q241: 'es',
    Q800: 'es',
    Q736: 'es',
    Q750: 'es',
    Q733: 'es',
    Q77: 'es',
    Q786: 'es',
    Q774: 'es',
    Q792: 'es',
    Q783: 'es',
    Q811: 'es',
    Q804: 'es',
    Q1029: 'pt',
    Q916: 'pt',
    Q1011: 'pt',
    Q1027: 'fr',
    Q1032: 'fr',
  };
  const LISTING_TPL = /^(see|do|buy|eat|drink|sleep|listing|go|vcard|marker|poi)$/i;

  const memo = new Map(); // pro Sitzung: Ergebnis je Aktivität
  let googleCalls = 0;
  const GOOGLE_CAP = 10;

  const norm = (s) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/\(.*?\)/g, '')
      .replace(/[^\p{L}\p{N} ]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const sameName = (a, b) => {
    a = norm(a);
    b = norm(b);
    return (
      !!a &&
      !!b &&
      (a === b || (Math.min(a.length, b.length) >= 5 && (a.includes(b) || b.includes(a))))
    );
  };
  const clip = (t, n) => {
    t = String(t || '')
      .replace(/\s+/g, ' ')
      .trim();
    return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + ' …' : t;
  };
  let reached = 0; // erfolgreiche Antworten – ohne eine einzige gilt der Versuch als „offline“
  // hi: Bildsuche für sichtbare Karten – darf vor der Hintergrund-Anreicherung drankommen
  async function wiki(host, params, hi = false) {
    const q = Object.entries(params)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join('&');
    const d = await fetchWikiJson(`https://${host}/w/api.php?${q}&format=json&formatversion=2`, hi);
    if (d) reached++;
    return d;
  }

  // ── 1. Wikidata ────────────────────────────────────────────────────
  // Sprachen, in denen ein Name in fremder Schrift wahrscheinlich steht (橘橋 → ja)
  function scriptLangs(t) {
    t = String(t || '');
    if (/[\u3040-\u30ff]/.test(t)) return ['ja'];
    if (/[\uac00-\ud7af]/.test(t)) return ['ko'];
    if (/[\u4e00-\u9fff]/.test(t)) return ['ja', 'zh'];
    if (/[\u0e00-\u0e7f]/.test(t)) return ['th'];
    if (/[\u0400-\u04ff]/.test(t)) return ['ru'];
    if (/[\u0590-\u05ff]/.test(t)) return ['he'];
    if (/[\u0600-\u06ff]/.test(t)) return ['ar'];
    if (/[\u0370-\u03ff]/.test(t)) return ['el'];
    return [];
  }
  async function qidFromWikipedia(title, hi = false) {
    for (const lang of ['de', 'en']) {
      try {
        const d = await wiki(
          `${lang}.wikipedia.org`,
          {
            action: 'query',
            titles: title,
            prop: 'pageprops',
            ppprop: 'wikibase_item',
            redirects: 1,
          },
          hi,
        );
        const q = d?.query?.pages?.[0]?.pageprops?.wikibase_item;
        if (q) return q;
      } catch (e) {
        /* nächste Sprache */
      }
    }
    return '';
  }
  async function entities(ids, props, hi = false) {
    if (!ids.length) return {};
    const d = await wiki(
      'www.wikidata.org',
      { action: 'wbgetentities', ids: ids.join('|'), props, languages: 'de|en|ja' },
      hi,
    );
    return d?.entities || {};
  }
  const claimVals = (e, p) =>
    (e?.claims?.[p] || []).map((c) => c?.mainsnak?.datavalue?.value).filter((v) => v != null);
  function coordOf(e) {
    const v = claimVals(e, 'P625')[0];
    return v && typeof v.latitude === 'number' ? { lat: v.latitude, lng: v.longitude } : null;
  }
  // Namenssuche, dann den Treffer nehmen, der wirklich an dieser Stelle liegt.
  async function qidBySearch(title, lat, lng, hi = false) {
    if (lat == null || lng == null) return '';
    const ids = new Set();
    const own = scriptLangs(title);
    for (const lang of own.length ? own : ['en', 'de']) {
      try {
        const d = await wiki(
          'www.wikidata.org',
          { action: 'wbsearchentities', search: title, language: lang, uselang: lang, limit: 7 },
          hi,
        );
        (d?.search || []).forEach((x) => x?.id && ids.add(x.id));
      } catch (e) {
        /* weiter */
      }
      if (ids.size >= 7) break;
    }
    if (!ids.size) return '';
    const ents = await entities([...ids].slice(0, 10), 'claims', hi);
    let best = '',
      bestD = Infinity;
    for (const [id, e] of Object.entries(ents)) {
      const c = coordOf(e);
      if (!c) continue;
      const d = distanceKm(lat, lng, c.lat, c.lng);
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    return bestD <= NEAR_KM ? best : '';
  }
  async function labels(ids) {
    const out = {};
    if (!ids.length) return out;
    const ents = await entities(ids.slice(0, 30), 'labels').catch(() => ({}));
    for (const [id, e] of Object.entries(ents))
      out[id] = {
        de: e?.labels?.de?.value || e?.labels?.en?.value || '',
        en: e?.labels?.en?.value || '',
        ja: e?.labels?.ja?.value || '',
      };
    return out;
  }
  function year(v) {
    const m = /^([+-])(\d+)-/.exec(v?.time || '');
    if (!m) return '';
    const y = Number(m[2]);
    return m[1] === '-' ? `${y} v. Chr.` : String(y);
  }
  // Fakten als kurze deutsche Zeilen (für den Quelltext und die Kartenzeile)
  async function factsOf(e) {
    const heritage = claimVals(e, 'P1435')
      .map((v) => v.id)
      .filter(Boolean);
    const kinds = claimVals(e, 'P31')
      .map((v) => v.id)
      .filter(Boolean)
      .slice(0, 3);
    const lab = await labels([...new Set([...heritage, ...kinds])]);
    const facts = [],
      factsL = []; // dieselben Auszeichnungen auf Englisch und Japanisch (gleiche Reihenfolge)
    heritage.forEach((id) => {
      const l =
        id === 'Q9259'
          ? { de: 'UNESCO-Welterbe', en: 'UNESCO World Heritage Site', ja: 'ユネスコ世界遺産' }
          : lab[id];
      if (!l?.de || facts.includes(l.de)) return;
      facts.push(l.de);
      factsL.push({ en: l.en, ja: l.ja });
    });
    const kindLabels = kinds.map((id) => lab[id]?.de).filter(Boolean);
    const built = year(claimVals(e, 'P571')[0]) || year(claimVals(e, 'P580')[0]);
    const site =
      claimVals(e, 'P856').find((v) => typeof v === 'string' && /^https?:\/\//.test(v)) || '';
    const height = claimVals(e, 'P2048')[0] || claimVals(e, 'P2044')[0];
    const h = height && height.amount ? Math.round(Math.abs(Number(height.amount))) : 0;
    return { facts, factsL, kinds: kindLabels, built, site, height: h };
  }
  function siteLang(e) {
    const country = claimVals(e, 'P17').map((v) => v.id)[0];
    // Land nicht in der Liste: Sprache des Reiselands (genutzt wird nur ein dort verknüpfter Artikel)
    const trip = typeof tripLangCode === 'string' ? tripLangCode.split('-')[0] : '';
    return COUNTRY_LANG[country] || (country ? trip : '');
  }

  // Deutscher Name eines Orts: Titel des deutschen Wikipedia-Artikels, sonst deutsche Wikidata-
  // Bezeichnung – nie eine wörtliche Maschinenübersetzung („Park Dome von Kumamoto“).
  function germanName(e, lang = 'de') {
    const t = (e?.sitelinks?.[lang + 'wiki']?.title || e?.labels?.[lang]?.value || '')
      .replace(/\s*[(（][^)）]*[)）]\s*$/, '')
      .trim();
    return t.length > 1 && t.length < 120 ? t : '';
  }
  // Für viele Orte auf einmal (z. B. alle mit bekannter Wikidata-ID): { Q…: 'Name' } – Deutsch oder Japanisch
  async function germanNames(qids, lang = 'de') {
    const out = {};
    for (let i = 0; i < qids.length; i += 50) {
      const ents = await entities(qids.slice(i, i + 50), 'sitelinks|labels').catch(() => null);
      if (!ents) return null;
      for (const [id, e] of Object.entries(ents)) out[id] = germanName(e, lang);
    }
    return out;
  }

  // ── 2. Wikipedia-Einleitungen ───────────────────────────────────────
  async function extract(lang, title) {
    try {
      const d = await wiki(`${lang}.wikipedia.org`, {
        action: 'query',
        titles: title,
        prop: 'extracts|pageimages',
        exintro: 1,
        explaintext: 1,
        exchars: 1200,
        pithumbsize: 960,
        redirects: 1,
      });
      const p = d?.query?.pages?.[0];
      if (!p || p.missing) return null;
      return { text: (p.extract || '').trim(), img: p.thumbnail?.source || null };
    } catch (e) {
      return null;
    }
  }

  // ── 3. Wikivoyage ─────────────────────────────────────────────────
  // Vorlagen-Parameter auf oberster Ebene (verschachtelte {{…}} und [[…]] überspringen)
  function templates(text) {
    const out = [];
    for (let i = text.indexOf('{{'); i >= 0; i = text.indexOf('{{', i + 2)) {
      let depth = 0,
        j = i;
      for (; j < text.length - 1; j++) {
        if (text[j] === '{' && text[j + 1] === '{') {
          depth++;
          j++;
        } else if (text[j] === '}' && text[j + 1] === '}') {
          depth--;
          j++;
          if (!depth) break;
        }
      }
      const body = text.slice(i + 2, j - 1);
      const parts = [];
      let cur = '',
        d = 0;
      for (let k = 0; k < body.length; k++) {
        const c = body[k],
          n = body[k + 1];
        if ((c === '{' && n === '{') || (c === '[' && n === '[')) {
          d++;
          cur += c + n;
          k++;
          continue;
        }
        if ((c === '}' && n === '}') || (c === ']' && n === ']')) {
          d--;
          cur += c + n;
          k++;
          continue;
        }
        if (c === '|' && d === 0) {
          parts.push(cur);
          cur = '';
          continue;
        }
        cur += c;
      }
      parts.push(cur);
      const name = parts.shift().trim();
      if (!LISTING_TPL.test(name)) continue;
      const p = {};
      parts.forEach((s) => {
        const eq = s.indexOf('=');
        if (eq > 0) p[s.slice(0, eq).trim().toLowerCase()] = s.slice(eq + 1).trim();
      });
      p._tpl = name.toLowerCase();
      out.push(p);
    }
    return out;
  }
  const wikiPlain = (t) =>
    String(t || '')
      .replace(/\{\{\s*(?:w|wikipedia)\s*\|([^{}|]*)(?:\|([^{}|]*))?\}\}/gi, (m, a, b) =>
        (b || a).trim(),
      )
      .replace(/\{\{[^{}]*\}\}/g, '')
      .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1')
      .replace(/\[https?:\/\/\S+\s([^\]]*)\]/g, '$1')
      .replace(/'{2,}/g, '')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  const voyageCache = new Map(),
    voyagePages = new Map();
  // Wikitext einer Wikivoyage-Seite, pro Sitzung einmal (viele Aktivitäten derselben Stadt)
  function voyageText(host, page) {
    const key = `${host}|${page}`;
    if (!voyagePages.has(key))
      voyagePages.set(
        key,
        wiki(host, { action: 'parse', page, prop: 'wikitext', redirects: 1 })
          .then((pd) => pd?.parse?.wikitext || '')
          .catch(() => ''),
      );
    return voyagePages.get(key);
  }
  // Eintrag (see/do/eat …) zu dieser Aktivität in der Stadt- bzw. Bezirksseite: { body, image }
  async function voyageHit(lang, title, qid, place) {
    const host = `${lang}.wikivoyage.org`;
    const key = `${lang}|${title}|${place}`;
    if (voyageCache.has(key)) return voyageCache.get(key);
    const job = (async () => {
      const d = await wiki(host, {
        action: 'query',
        list: 'search',
        srsearch: `"${title}"`,
        srlimit: 3,
        srnamespace: 0,
      });
      const pages = (d?.query?.search || []).map((x) => x.title);
      if (place && !pages.some((p) => sameName(p, place))) pages.push(place);
      for (const page of pages.slice(0, 4)) {
        const text = await voyageText(host, page);
        if (!text) continue;
        const tpl = templates(text);
        const hit =
          tpl.find((p) => qid && p.wikidata === qid) ||
          tpl.find((p) => sameName(p.name, title) || sameName(p.alt, title));
        if (!hit) continue;
        const body = wikiPlain(hit.content || hit.description || hit.beschreibung || '');
        const image = String(hit.image || hit.bild || '')
          .replace(/^(File|Datei|Bild|Image):/i, '')
          .trim();
        if ((body && body.length > 20) || image)
          return { body: body.length > 20 ? body : '', image: NOT_PHOTO.test(image) ? '' : image };
      }
      return { body: '', image: '' };
    })().catch(() => ({ body: '', image: '' }));
    voyageCache.set(key, job);
    return job;
  }
  const voyage = (lang, title, qid, place) =>
    voyageHit(lang, title, qid, place).then((h) => h.body);
  // Foto des Wikivoyage-Eintrags (genau zugeordnet: gleicher Name oder gleiche Wikidata-ID)
  async function voyageImage(a, qid) {
    const names = [...new Set([a.title, a.titleDe].filter(Boolean))];
    for (const lang of ['de', 'en'])
      for (const n of names) {
        const f = (await voyageHit(lang, n, qid, a.topPlace)).image;
        if (f) return (await commonsThumb(f)) || filePath(f);
      }
    return '';
  }

  // ── 4. OpenStreetMap (über die Wikidata-Verknüpfung) ──────────────────
  async function osm(qid, lat, lng) {
    if (!qid || lat == null) return null;
    const q = `[out:json][timeout:8];nwr(around:800,${lat},${lng})["wikidata"="${qid}"];out tags 1;`;
    for (const host of ['overpass-api.de', 'overpass.kumi.systems']) {
      try {
        const res = await fetch(`https://${host}/api/interpreter?data=${encodeURIComponent(q)}`, {
          signal: AbortSignal.timeout(9000),
        });
        if (!res.ok) continue;
        const t = (await res.json())?.elements?.[0]?.tags;
        if (!t) return null;
        return {
          desc: t['description:de'] || t['description:en'] || t.description || '',
          hours: t.opening_hours || '',
          image: osmImage(t),
          fee: t.fee || t.charge || '',
          site: t.website || t['contact:website'] || '',
          wheelchair: t.wheelchair || '',
        };
      } catch (e) {
        /* nächster Server */
      }
    }
    return null;
  }

  // ── Bilder ─────────────────────────────────────────────────────────
  // Reihenfolge: genau zugeordnet vor „in der Nähe“. Restaurants/Geschäfte nie per Umkreis-
  // Suche auf Commons (zeigt dort oft das Nachbarhaus), höchstens die Straßenansicht.
  // Keine Fotos des Orts: Flaggen, Wappen, Karten, Logos, Grafiken
  const NOT_PHOTO =
    /(flag[_ ]of|flagge|coat[_ ]of[_ ]arms|wappen|emblem|seal[_ ]of|locator|location[_ ]map|relief[_ ]map|[_ (-]maps?[._ )-]|karte|logo|icon|\.svg)/i;
  const filePath = (name) =>
    `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(
      String(name)
        .replace(/^File:/i, '')
        .trim(),
    )}?width=960`;
  function osmImage(t) {
    if (!t) return '';
    if (/^https?:\/\/\S+\.(jpe?g|png|webp)(\?|$)/i.test(t.image || '')) return t.image;
    if (/^File:/i.test(t.wikimedia_commons || '')) return filePath(t.wikimedia_commons);
    if (/commons\.wikimedia\.org\/wiki\/File:/i.test(t.image || ''))
      return filePath(decodeURIComponent(t.image.split('/File:')[1]));
    return '';
  }
  async function overpass(q) {
    for (const host of ['overpass-api.de', 'overpass.kumi.systems']) {
      try {
        const res = await fetch(`https://${host}/api/interpreter?data=${encodeURIComponent(q)}`, {
          signal: AbortSignal.timeout(9000),
        });
        if (res.ok) return (await res.json())?.elements || [];
      } catch (e) {
        /* nächster Server */
      }
    }
    return null;
  }
  // OSM-Objekt mit gleichem Namen direkt an der Stelle (für Restaurants ohne Wikidata)
  async function osmByName(title, lat, lng) {
    if (lat == null) return null;
    const els = await overpass(
      `[out:json][timeout:8];nwr(around:80,${lat},${lng})[name];out tags 20;`,
    );
    return (
      (els || [])
        .map((e) => e.tags || {})
        .find((t) =>
          ['name', 'name:en', 'name:de', 'name:ja', 'name:latin', 'int_name'].some((k) =>
            sameName(t[k], title),
          ),
        ) || null
    );
  }
  // Alle markanten Wörter eines der Namen kommen im Dateinamen vor (nicht nur „in der Nähe“)
  function fileFits(file, names) {
    const f =
      ' ' +
      norm(
        String(file)
          .replace(/^File:/i, '')
          .replace(/\.\w+$/, '')
          .replace(/_/g, ' '),
      ) +
      ' ';
    return names.some((n) => {
      const w = norm(n)
        .split(' ')
        .filter((x) => x.length >= 3 || (x.length >= 2 && /[^\x00-\x7f]/.test(x)));
      return w.length > 0 && w.every((x) => f.includes(' ' + x + ' '));
    });
  }
  // ── Fotos über Beschreibung und Kategorien ──
  // Viele Commons-Fotos nennen den Ort nicht im Dateinamen, wohl aber in Beschreibung oder Kategorie
  // („Asahikawara-menmura.jpg“: „あさひかわラーメン村正面“). Es zählt nur, wenn ein ganzer Name des Ziels vorkommt
  // UND der Ort stimmt: Koordinaten des Fotos in der Nähe oder die Gemeinde im Text.
  const KIND_WORDS = new Set(
    'park garden museum gallery shrine temple castle zoo aquarium restaurant cafe bar shop store market mall station tower bridge church lake river mountain beach onsen hotel ramen sushi sake village town center centre the and of in at de la le museum galerie schrein tempel burg schloss garten markt turm brücke kirche see berg strand'.split(
      ' ',
    ),
  );
  const plainText = (v) =>
    String(v || '')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&\w+;/g, ' ');
  const hayOf = (t) => ' ' + norm(plainText(t).replace(/[()]/g, ' ')) + ' ';
  // Wie gut passt das Foto? 0 = nicht sicher derselbe Ort. at = { lat, lng } oder null, places = Gemeinde(n)
  // shop (Lokale und Geschäfte): { type, brand }. Namen wiederholen sich dort. Ohne Koordinaten am Foto gilt:
  // bei Ketten nie (andere Filiale), bei nur einem eigenen Wort („Mizuno“: auch ein Sportgeschäft in Osaka)
  // nur, wenn das Foto erkennbar von der gleichen Art handelt.
  const FOOD_WORDS = /restaurant|ramen|sushi|noodle|\bfood|cuisine|dish|izakaya|caf[eé]|coffee|bakery|\bbars?\b|eatery|料理|食堂|飲食|居酒屋|喫茶|ラーメン|寿司|お好み焼/i; // prettier-ignore
  const SHOP_WORDS = /shop|store|mall|market|arcade|商店|市場|百貨店/i;
  function photoFits(p, names, places, at, shop = null) {
    const meta = p.imageinfo?.[0]?.extmetadata || {};
    const parts = [
      hayOf(String(p.title || '').replace(/^File:/i, '').replace(/\.\w+$/, '').replace(/_/g, ' ')), // prettier-ignore
      hayOf(meta.ImageDescription?.value),
      hayOf(String(meta.Categories?.value || '').replace(/\|/g, ' ; ')),
    ];
    const all = parts.join(' ');
    const c = p.coordinates?.[0];
    const km = c && at ? distanceKm(at.lat, at.lng, c.lat, c.lon) : null;
    if (km != null && km > (shop?.brand ? 0.4 : shop ? 1.5 : 5)) return 0;
    if (shop?.brand && km == null) return 0;
    const sameKind = !shop || km != null || (shop.type === '🍣 Restaurant' ? FOOD_WORDS : SHOP_WORDS).test(parts.join(' ')); // prettier-ignore
    const inTown = places.some((x) => norm(x) && all.includes(' ' + norm(x) + ' '));
    let best = 0;
    for (const n of names) {
      const name = norm(n);
      if (!name) continue;
      const cjk = scriptLangs(n).length > 0;
      let hits;
      if (cjk) {
        const key = name.replace(/ /g, '');
        if (key.length < 3) continue;
        hits = parts.map((t) => t.replace(/ /g, '').includes(key));
        // Lange Namen in Landesschrift sind für sich eindeutig, kurze (男山) brauchen den Ort dazu
        if (key.length < 6 && !inTown && !(km != null && km <= 1.5)) continue;
      } else {
        const words = name.split(' ').filter((w) => w.length >= 3 || /\d/.test(w));
        // „Asahikawa Park“ allein sagt nichts: mindestens ein eigenes Wort neben Art und Gemeinde
        const own = words.filter(
          (w) => !KIND_WORDS.has(w) && !places.some((x) => norm(x).split(' ').includes(w)),
        );
        if (!own.length || (own.length < 2 && !sameKind)) continue;
        if (!inTown && !(km != null && km <= 1.5)) continue;
        hits = parts.map((t) => words.every((w) => t.includes(' ' + w + ' ')));
        if (!hits.some(Boolean) && words.every((w) => all.includes(' ' + w + ' '))) hits = [false, false, true]; // prettier-ignore
      }
      if (hits.some(Boolean)) best = Math.max(best, (hits[0] ? 4 : hits[1] ? 3 : 2) + (km != null ? 1 : 0)); // prettier-ignore
    }
    return best;
  }
  // Eintrag desselben Ziels im OpenStreetMap-Verzeichnis (Nominatim): alle Namen, auch in Landesschrift, dazu
  // Wikidata, Wikipedia-Artikel und Bildverweis. Nur im engen Umkreis und nur bei gleichem Namen.
  const osmPlaces = new Map();
  function osmPlace(a) {
    const key = `${a.title}|${a.lat}|${a.lng}`;
    if (!osmPlaces.has(key))
      osmPlaces.set(
        key,
        askOsmPlace(a).catch(() => null),
      );
    return osmPlaces.get(key);
  }
  async function askOsmPlace(a) {
    if (a.lat == null || typeof nominatimFetch !== 'function') return null;
    const own = [...new Set([a.title, a.orig, a.titleDe].filter(Boolean))];
    const box = [a.lng - 0.02, a.lat + 0.015, a.lng + 0.02, a.lat - 0.015].map((x) => x.toFixed(3));
    for (const q of own.slice(0, 2)) {
      const r = await nominatimFetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=5&extratags=1&namedetails=1&addressdetails=1&accept-language=en&bounded=1&viewbox=${box}&q=${encodeURIComponent(q)}`,
      );
      if (!r.ok) continue;
      const hit = ((await r.json()) || []).find((x) =>
        [x.name, ...Object.values(x.namedetails || {})].some((n) =>
          own.some((o) => sameName(n, o)),
        ),
      );
      if (!hit) continue;
      const tags = hit.extratags || {};
      const d = hit.namedetails || {};
      return {
        names: [...new Set([hit.name, d.name, d['name:en'], d['name:ja'], d['name:de'], d.official_name, d.alt_name].filter(Boolean))], // prettier-ignore
        wikidata: /^Q\d+$/.test(tags.wikidata || '') ? tags.wikidata : '',
        wikipedia: /^[a-z-]{2,12}:.+/.test(tags.wikipedia || '') ? tags.wikipedia : '',
        image: osmImage(tags),
        brand: !!(tags.brand || tags['brand:wikidata']),
        id: /^(node|way|relation)$/.test(hit.osm_type || '')
          ? hit.osm_type[0].toUpperCase() + hit.osm_id
          : '',
        site: !!(tags.website || tags['contact:website'] || tags.url),
        town: townFromAddress(hit.address) || '',
      };
    }
    return null;
  }
  async function osmPlaceImage(a) {
    const o = await osmPlace(a);
    if (!o) return '';
    if (o.image) return o.image;
    const img = o.wikidata && (await wikidataImage(o.wikidata).catch(() => ''));
    if (img) return img;
    if (o.wikipedia) {
      const i = o.wikipedia.indexOf(':');
      const page = await wpPage(o.wikipedia.slice(0, i), o.wikipedia.slice(i + 1)).catch(
        () => null,
      );
      if (page?.url) return page.url;
    }
    return o.wikidata ? commonsDepicts(o.wikidata, true) : '';
  }
  // Vorschaubild der offiziellen Website aus dem OSM-Eintrag. Viele Seiten zeigen dort nur ihr Logo: Das hat
  // sehr wenig Daten je Bildpunkt oder ist eine PNG-Grafik (geprüft an echten Seiten) – dann lieber kein Bild.
  function looksLikePhoto({ image, type, bytes }, w, h) {
    if (/logo|icon|no-?_?image|dummy|placeholder/i.test(image.split('/').pop())) return false;
    if (w < 400 || h < 200 || w / h > 2.6 || h / w > 2) return false;
    return bytes / (w * h) >= (type === 'image/png' ? 0.4 : /jpe?g/.test(type) ? 0.06 : 0.03);
  }
  async function siteImage(a) {
    const o = await osmPlace(a);
    if (!o?.id || !o.site || !window.fetchSiteImage) return '';
    let r;
    try {
      r = await window.fetchSiteImage(o.id);
    } catch (e) {
      window.imageSearchTimeout?.(); // Netzfehler: später erneut suchen
      return '';
    }
    if (!/^https:\/\//.test(r?.image || '') || !r.site) return '';
    const size = await new Promise((done) => {
      const img = new Image();
      img.onload = () => done([img.naturalWidth, img.naturalHeight]);
      img.onerror = () => done(null);
      img.src = r.image;
    });
    return size && looksLikePhoto(r, ...size) ? { url: r.image, site: r.site } : '';
  }
  async function commonsText(a) {
    const o = await osmPlace(a);
    const town = o?.town || (await townAt(a));
    const names = [...new Set([a.title, a.orig, a.titleDe, ...(o?.names || [])].filter(Boolean))];
    // Gemeinde, in der das Ziel wirklich liegt; die Station nur, wenn sie nicht zu ermitteln ist
    const places = [town || a.topPlace].filter(Boolean);
    const at = a.lat != null ? { lat: a.lat, lng: a.lng } : null;
    const shop = isBusiness(a) ? { type: a.type, brand: !!o?.brand } : null;
    for (const n of names.slice(0, 5)) {
      const q = n.replace(/["():|]/g, ' ').trim();
      const latin = !scriptLangs(n).length;
      const asks = latin && places[0] && !norm(n).includes(norm(places[0])) ? [`${q} ${places[0]}`, q] : [q]; // prettier-ignore
      for (const ask of asks) {
        const d = await wiki(
          'commons.wikimedia.org',
          {
            action: 'query',
            generator: 'search',
            gsrsearch: `${ask} filetype:bitmap`,
            gsrnamespace: 6,
            gsrlimit: 10,
            prop: 'imageinfo|coordinates',
            iiprop: 'url|mime|extmetadata',
            iiextmetadatafilter: 'ImageDescription|Categories',
            iiurlwidth: 960,
          },
          true,
        );
        const hit = byIndex(d)
          .filter(isPhoto)
          .map((p) => [photoFits(p, names, places, at, shop), p])
          .filter(([s]) => s > 0)
          .sort((x, y) => y[0] - x[0])[0];
        if (hit) return hit[1].imageinfo[0].thumburl || '';
      }
    }
    return '';
  }
  const isPhoto = (p) =>
    /image\/(jpeg|png|webp)/.test(p.imageinfo?.[0]?.mime || '') && !NOT_PHOTO.test(p.title);
  const byIndex = (d) => (d?.query?.pages || []).sort((x, y) => (x.index ?? 0) - (y.index ?? 0));
  const choice = (p, src) => ({
    url: p.imageinfo[0].thumburl || '',
    title: p.title.replace(/^File:/i, '').replace(/\.\w+$/, ''),
    src,
  });
  // Mehrere Fotos zur Auswahl („Falsches Bild“, features/imagepick.js): genau zugeordnete zuerst, dann nach
  // Namen, dann alles aus der Nähe. add(liste) kommt je Quelle; liefert false, wenn keine Quelle antwortete.
  async function imageChoices(a, add) {
    const COMMONS = 'commons.wikimedia.org';
    const query = (o) => wiki(COMMONS, { action: 'query', prop: 'imageinfo', iiprop: 'url|mime', iiurlwidth: 960, ...o }, true); // prettier-ignore
    const search = (q, n) => query({ generator: 'search', gsrsearch: `${q} filetype:bitmap`, gsrnamespace: 6, gsrlimit: n }); // prettier-ignore
    const own = [...new Set([a.title, a.titleDe].filter(Boolean))];
    const word = (n) => n.replace(/["():]/g, ' ').trim();
    let ok = 0;
    const take = async (p, src) => {
      const d = await p.catch(() => null);
      if (!d || d.error) return; // „Suche überlastet“ kommt mit Status 200
      ok++;
      add(
        byIndex(d)
          .filter(isPhoto)
          .map((x) => choice(x, src)),
      );
    };
    if (a.wikidata) {
      const img = await soft(wikidataImage(a.wikidata), 5000, '');
      if (img) add([{ url: img, title: actName(a), src: 'Wikidata' }]);
      await take(search(`haswbstatement:P180=${a.wikidata}`, 12), 'Wikimedia Commons');
    }
    // Mit der Gemeinde, in der das Ziel wirklich liegt: Ausflüge hängen an der Station („Asahikawa“), Fotos nennen
    // aber den Ort („The Christmas-tree called in Biei“)
    const osm = await osmPlace(a);
    const town = osm?.town || (await townAt(a));
    const near = [...new Set([town, a.topPlace].filter(Boolean))];
    for (const place of near)
      for (const n of own) await take(search(`${word(n)} ${place}`, 8), 'Wikimedia Commons');
    if (a.lat != null)
      await take(query({ generator: 'geosearch', ggscoord: `${a.lat}|${a.lng}`, ggsradius: 1000, ggsnamespace: 6, ggslimit: 12 }), _t('imagepick.inDerNaehe')); // prettier-ignore
    // Name in Landesschrift aus dem OSM-Verzeichnis (あさひかわラーメン村)
    const local = (osm?.names || []).filter((n) => scriptLangs(n).length && n !== a.orig);
    for (const n of local.slice(0, 1)) await take(search(word(n), 8), 'Wikimedia Commons');
    // Der Originalname allein zuletzt: Allerweltsnamen („Weihnachtsbaum“) treffen Fotos aus aller Welt
    if (a.orig) await take(search(word(a.orig), 8), 'Wikimedia Commons');
    const [ov, sv] = await Promise.all([soft(openverse(a), 9000, ''), soft(streetView(a), 6000, null)]); // prettier-ignore
    if (ov) add([{ url: ov, title: actName(a), src: 'Openverse' }]);
    if (sv?.url) add([{ url: sv.url, title: actName(a), src: sv.src }]);
    return ok > 0 || !!ov || !!sv?.url;
  }
  const actName = (a) =>
    typeof actTitle === 'function' ? actTitle(a) : a.titleDe || a.title || '';
  async function townAt(a) {
    if (a.lat == null || typeof nominatimFetch !== 'function') return '';
    try {
      const r = await nominatimFetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${a.lat.toFixed(3)}&lon=${a.lng.toFixed(3)}&zoom=10&addressdetails=1&accept-language=en`,
      );
      return townFromAddress((await r.json())?.address) || '';
    } catch (e) {
      return ''; // ohne Gemeinde geht es mit der Station weiter
    }
  }
  async function commonsNear(lat, lng, names = [], hi = false) {
    try {
      const d = await wiki(
        'commons.wikimedia.org',
        {
          action: 'query',
          generator: 'geosearch',
          ggscoord: `${lat}|${lng}`,
          // Der Dateiname muss den Ort nennen; bei mehrteiligen Namen darf das Foto daher aus größerem
          // Abstand stammen (Landschaftsfotos tragen den Standort des Fotografen)
          ggsradius: names.some((n) => norm(n).includes(' ')) ? 1000 : 120,
          ggsnamespace: 6,
          ggslimit: 30,
          prop: 'imageinfo',
          iiprop: 'url|mime',
          iiurlwidth: 960,
        },
        hi,
      );
      // Nur Fotos, deren Dateiname den Ort nennt: das nächstgelegene Foto zeigte sonst oft
      // etwas ganz anderes (z. B. eine Brücke beim Kunstmuseum).
      const pages = (d?.query?.pages || []).filter(
        (p) =>
          /image\/(jpeg|png|webp)/.test(p.imageinfo?.[0]?.mime || '') &&
          !NOT_PHOTO.test(p.title) &&
          fileFits(p.title, names),
      );
      pages.sort((x, y) => (x.index ?? 0) - (y.index ?? 0));
      return pages[0]?.imageinfo?.[0]?.thumburl || '';
    } catch (e) {
      return '';
    }
  }
  // Commons-Fotos, die laut strukturierten Daten genau dieses Objekt zeigen („zeigt“ = P180)
  async function commonsDepicts(qid, hi = false) {
    if (!qid) return '';
    try {
      const d = await wiki(
        'commons.wikimedia.org',
        {
          action: 'query',
          generator: 'search',
          gsrsearch: `haswbstatement:P180=${qid} filetype:bitmap`,
          gsrnamespace: 6,
          gsrlimit: 10,
          prop: 'imageinfo',
          iiprop: 'url|mime',
          iiurlwidth: 960,
        },
        hi,
      );
      const pages = (d?.query?.pages || []).filter(
        (p) =>
          /image\/(jpeg|png|webp)/.test(p.imageinfo?.[0]?.mime || '') && !NOT_PHOTO.test(p.title),
      );
      pages.sort((x, y) => (x.index ?? 0) - (y.index ?? 0));
      return pages[0]?.imageinfo?.[0]?.thumburl || '';
    } catch (e) {
      return '';
    }
  }
  // Openverse (freie Fotos u. a. von Flickr, ohne Schlüssel) – nur über den Namen zugeordnet, daher
  // letzte Notlösung: Titel muss alle markanten Wörter des Namens enthalten, dazu die Stadt im Titel
  // oder in den Schlagwörtern. Anonym stark gedrosselt → wenige Anfragen pro Sitzung, bei 429 Schluss.
  let openverseCalls = 0,
    openverseOff = false;
  const OPENVERSE_CAP = 25;
  async function openverse(a) {
    if (openverseOff || openverseCalls >= OPENVERSE_CAP || !a.title) return '';
    const names = [...new Set([a.title, a.titleDe].filter(Boolean))];
    const place = norm(a.topPlace);
    for (const n of names) {
      if (openverseCalls >= OPENVERSE_CAP) break;
      openverseCalls++;
      try {
        const res = await fetch(
          `https://api.openverse.org/v1/images/?q=${encodeURIComponent(`${n} ${a.topPlace || ''}`.trim())}&page_size=20&mature=false&category=photograph`,
          { signal: AbortSignal.timeout(8000) },
        );
        if (res.status === 429 || res.status === 401) {
          openverseOff = true;
          return '';
        }
        if (!res.ok) continue;
        reached++;
        const list = (await res.json())?.results || [];
        const hit = list.find((r) => {
          if (!r?.thumbnail || !fileFits(r.title || '', [n])) return false;
          const ctx = ' ' + norm([r.title, ...(r.tags || []).map((t) => t?.name)].join(' ')) + ' ';
          return !place || ctx.includes(' ' + place.split(' ')[0] + ' ');
        });
        if (hit) return hit.thumbnail;
      } catch (e) {
        /* nächster Name */
      }
    }
    return '';
  }
  // Artikel in der Landessprache, der genau an dieser Stelle liegt und so heißt (橘橋 (宮崎市))
  async function wikiNear(lang, title, lat, lng, hi = false) {
    if (lat == null || !title) return null;
    try {
      const d = await wiki(
        `${lang}.wikipedia.org`,
        {
          action: 'query',
          generator: 'geosearch',
          ggscoord: `${lat}|${lng}`,
          ggsradius: 400,
          ggslimit: 20,
          prop: 'pageimages|pageprops',
          piprop: 'thumbnail',
          pithumbsize: 960,
          ppprop: 'wikibase_item',
        },
        hi,
      );
      const base = (t) =>
        String(t || '')
          .replace(/\s*[(（][^)）]*[)）]\s*$/, '')
          .trim();
      const page = (d?.query?.pages || []).find((p) => sameName(base(p.title), title));
      if (!page) return null;
      const src = page.thumbnail?.source || '';
      return {
        url: NOT_PHOTO.test(decodeURIComponent(src.split('/').pop() || '')) ? '' : src,
        qid: page.pageprops?.wikibase_item || '',
      };
    } catch (e) {
      return null;
    }
  }
  async function mapillary(lat, lng) {
    if (lat == null) return '';
    try {
      const list = (await viaServer('mapillary', { lat, lng }))?.data || [];
      let best = '',
        bestD = Infinity;
      list.forEach((x) => {
        const c = x.computed_geometry?.coordinates;
        const dist = c ? distanceKm(lat, lng, c[1], c[0]) : 1;
        if (x.thumb_1024_url && dist < bestD) {
          bestD = dist;
          best = x.thumb_1024_url;
        }
      });
      return best;
    } catch (e) {
      return '';
    }
  }
  // Schlüsselpflichtige Dienste über den Cloudflare-Worker (serverPlaces in app.js); null, wenn dort nicht eingerichtet.
  const viaServer = (op, params) =>
    typeof window.serverPlaces === 'function'
      ? window.serverPlaces(op, params)
      : Promise.resolve(null);
  // ── Sammelanfragen ──────────────────────────────────────────────
  // Viele Karten fragen fast gleichzeitig nach Bildern. Statt pro Karte einzeln zu fragen,
  // werden Anfragen ~40 ms gesammelt und gebündelt gestellt (Wikimedia erlaubt bis zu 50
  // Titel/IDs pro Anfrage) – weniger Anfragen, weniger Warten in der Drossel.
  function batcher(fetchMany, max = 50, wait = 40) {
    let queue = new Map(),
      timer = null;
    async function flush() {
      timer = null;
      const batch = queue;
      queue = new Map();
      const keys = [...batch.keys()];
      for (let i = 0; i < keys.length; i += max) {
        const part = keys.slice(i, i + max);
        let res = {};
        try {
          res = (await fetchMany(part)) || {};
        } catch (e) {
          /* einzeln leer */
        }
        part.forEach((k) => batch.get(k).forEach((r) => r(res[k] ?? null)));
      }
    }
    return (key) =>
      new Promise((r) => {
        if (!key) return r(null);
        if (!queue.has(key)) queue.set(key, []);
        queue.get(key).push(r);
        if (queue.size >= max) {
          if (timer) clearTimeout(timer);
          flush();
        } else if (!timer) timer = setTimeout(flush, wait);
      });
  }
  // Angefragter Titel → Seite (über „normalized“ und „redirects“ der Antwort)
  function resolveTitles(q, wanted) {
    const norm = {},
      redir = {};
    (q?.normalized || []).forEach((x) => {
      norm[x.from] = x.to;
    });
    (q?.redirects || []).forEach((x) => {
      redir[x.from] = x.to;
    });
    const pages = {};
    (q?.pages || []).forEach((pg) => {
      if (!pg.missing && !pg.invalid) pages[pg.title] = pg;
    });
    const out = {};
    wanted.forEach((t) => {
      let x = norm[t] || t;
      x = redir[x] || x;
      if (pages[x]) out[t] = pages[x];
    });
    return out;
  }
  // Wikipedia-Artikel gleichen Namens: Wikidata-ID + Artikelbild, je Sprache gebündelt
  const wpPageBatch = {};
  const wpPage = (lang, title) =>
    (wpPageBatch[lang] ??= batcher(async (titles) => {
      const d = await wiki(
        `${lang}.wikipedia.org`,
        {
          action: 'query',
          titles: titles.join('|'),
          prop: 'pageimages|pageprops',
          piprop: 'thumbnail',
          pithumbsize: 960,
          pilimit: 50,
          ppprop: 'wikibase_item',
          redirects: 1,
        },
        true,
      );
      const pages = resolveTitles(d?.query, titles),
        out = {};
      for (const [t, pg] of Object.entries(pages)) {
        const src = pg.thumbnail?.source || '';
        out[t] = {
          qid: pg.pageprops?.wikibase_item || '',
          url: src && !NOT_PHOTO.test(decodeURIComponent(src.split('/').pop() || '')) ? src : '',
        };
      }
      return out;
    }))(title);
  // Wikidata-Bild (P18) für viele IDs auf einmal; nur „claims“ ist groß → höchstens 20 je Anfrage
  // Dazu, ob und wo das Objekt überhaupt ein Ort ist (für placeFits). null = Abfrage gescheitert.
  const loadFacts = batcher(async (ids) => {
    const ents = await entities(ids, 'claims', true);
    const out = {};
    for (const id of ids) {
      if (!ents[id]?.claims) continue;
      const f = claimVals(ents[id], 'P18')[0];
      out[id] = {
        file: typeof f === 'string' && !NOT_PHOTO.test(f) ? f : '',
        at: coordOf(ents[id]),
        // ohne Koordinaten, aber verortet (Verwaltungseinheit, Standort, Landschaft) – z. B. Feste
        placed: ['P131', 'P276', 'P706'].some((k) => claimVals(ents[id], k).length > 0),
      };
    }
    return out;
  }, 20);
  // Prüfung und Bild fragen dieselbe ID: nur einmal laden
  const factsMemo = new Map();
  function wdFacts(qid) {
    if (!factsMemo.has(qid))
      factsMemo.set(
        qid,
        loadFacts(qid).then((f) => {
          if (!f) factsMemo.delete(qid);
          return f;
        }),
      );
    return factsMemo.get(qid);
  }
  const wdFile = (qid) => wdFacts(qid).then((f) => f?.file || '');
  // Beschreibt dieser Wikidata-Eintrag wirklich den Ort der Aktivität? Ein Aussichtspunkt namens
  // „Christmas tree“ bekam sonst Bild, Text und deutschen Namen vom Artikel über Weihnachtsbäume.
  // true/false, null = nicht erreichbar.
  async function placeFits(qid, a) {
    const f = await wdFacts(qid);
    if (!f) return null;
    if (!f.at) return f.placed;
    return a.lat == null || distanceKm(a.lat, a.lng, f.at.lat, f.at.lng) <= PLACE_KM;
  }
  // Commons-Datei → direktes Vorschaubild (spart den Umweg über Special:FilePath)
  const commonsThumb = batcher(async (files) => {
    const titles = files.map((f) => 'File:' + String(f).replace(/^File:/i, ''));
    const d = await wiki(
      'commons.wikimedia.org',
      {
        action: 'query',
        titles: titles.join('|'),
        prop: 'imageinfo',
        iiprop: 'url|mime',
        iiurlwidth: 960,
      },
      true,
    );
    const pages = resolveTitles(d?.query, titles),
      out = {};
    files.forEach((f, i) => {
      const ii = pages[titles[i]]?.imageinfo?.[0];
      if (ii && /image\/(jpeg|png|webp)/.test(ii.mime || '')) out[f] = ii.thumburl || ii.url || '';
    });
    return out;
  });
  // Bekanntheit: Hat der Ort einen Artikel in der englischen oder deutschen Wikipedia? Kleine
  // Schreine/Tempel haben meist nur einen japanischen (oder gar keinen). Gebündelt, bis zu 50 IDs.
  // Liefert { en, de } (Artikeltitel) oder null.
  const wikiLinks = batcher(async (ids) => {
    const d = await wiki(
      'www.wikidata.org',
      {
        action: 'wbgetentities',
        ids: ids.join('|'),
        props: 'sitelinks',
        sitefilter: 'enwiki|dewiki',
      },
      true,
    );
    if (!d?.entities) return {}; // Fehler/Limit: unbekannt (null), nicht „unbekannter Ort“
    const out = {};
    for (const id of ids) {
      const sl = d?.entities?.[id]?.sitelinks || {};
      out[id] =
        sl.enwiki || sl.dewiki ? { en: sl.enwiki?.title || '', de: sl.dewiki?.title || '' } : false;
    }
    return out;
  });
  // Artikel genau dieses Namens (ja: japanische Namen, en: lateinische) mit Koordinaten und
  // Wikidata-ID – gebündelt. So lässt sich prüfen, ob ein Ort ohne Wikidata-Verknüpfung (z. B. 宮崎神宮
  // aus den OSM-Daten) einen Artikel hat, der auch an dieser Stelle liegt. null = Abfrage fehlgeschlagen.
  const wikiByTitleBatch = {};
  const wikiByTitle = (lang, title) =>
    (wikiByTitleBatch[lang] ??= batcher(async (titles) => {
      const d = await wiki(
        `${lang}.wikipedia.org`,
        {
          action: 'query',
          titles: titles.join('|'),
          prop: 'pageprops|coordinates',
          ppprop: 'wikibase_item|disambiguation',
          colimit: 'max',
          redirects: 1,
        },
        true,
      );
      if (!d?.query) return {};
      const pages = resolveTitles(d.query, titles),
        out = {};
      titles.forEach((t) => {
        const pg = pages[t];
        out[t] =
          pg && !('disambiguation' in (pg.pageprops || {}))
            ? {
                title: pg.title,
                qid: pg.pageprops?.wikibase_item || '',
                lat: pg.coordinates?.[0]?.lat ?? null,
                lng: pg.coordinates?.[0]?.lon ?? null,
              }
            : false;
      });
      return out;
    }))(title);
  async function wikidataImage(qid) {
    const f = await wdFile(qid);
    if (!f) return '';
    return (await commonsThumb(f)) || filePath(f);
  }
  const soft = (p, ms, fallback = null) =>
    Promise.race([
      Promise.resolve(p).catch(() => fallback),
      new Promise((r) => setTimeout(() => r(fallback), ms)),
    ]);
  // Lange Geduld (das OSM-Verzeichnis erlaubt nur eine Anfrage pro Sekunde). Reicht sie nicht, gilt die Suche als
  // abgebrochen und wird beim nächsten Anzeigen wiederholt.
  function patient(p, ms = 40000) {
    let timer;
    const late = new Promise((r) => {
      timer = setTimeout(() => {
        window.imageSearchTimeout?.();
        r('');
      }, ms);
    });
    return Promise.race([Promise.resolve(p).catch(() => ''), late]).finally(() => clearTimeout(timer)); // prettier-ignore
  }
  // Erstes Ergebnis in Prioritäts-Reihenfolge: alle laufen schon parallel, gewartet wird nur auf die
  // höher priorisierten – ein Treffer der ersten Quelle ist also sofort da.
  async function firstInOrder(list) {
    for (const [src, p] of list) {
      const hit = await Promise.resolve(p).catch(() => '');
      if (hit) return { src, ...(typeof hit === 'string' ? { url: hit } : hit) };
    }
    return null;
  }

  // Freie Bildquellen kombiniert: alle unabhängigen Quellen starten gleichzeitig, genau
  // zugeordnete Treffer gehen vor „in der Nähe“. Liefert url '' wenn keine etwas hat.
  async function imageFor(a, { business = false } = {}) {
    const latin = !scriptLangs(a.title).length;
    // Name vor Ort: der Titel selbst oder der mitgespeicherte Originalname (クリスマスの木)
    const localName = latin ? a.orig || '' : a.title,
      own = scriptLangs(localName);
    const names = [a.title, a.titleDe, a.orig].filter(Boolean);
    let generic = false; // Artikel gleichen Namens gefunden, der aber nicht diesen Ort meint
    // Sofort parallel: Artikel gleichen Namens (de/en, nur lateinische Namen, gebündelt), Artikel in
    // der Landessprache genau an der Stelle, OSM-Objekt gleichen Namens (Lokale).
    const wp =
      !business && latin ? ['de', 'en'].map((l) => wpPage(l, a.title || '').catch(() => null)) : [];
    const localP =
      !business && !a.wikidata && own.length
        ? Promise.all(own.map((l) => wikiNear(l, localName, a.lat, a.lng, true))).then(
            (r) => r.find(Boolean) || null,
          )
        : Promise.resolve(null);
    const osmNameP = business
      ? osmByName(a.title, a.lat, a.lng)
          .then(osmImage)
          .catch(() => '')
      : null;
    // Wikidata-ID: bekannt → Artikel gleichen Namens → Wikidata-Suche mit Ortsabgleich → Artikel vor Ort
    const qidP = (async () => {
      if (business) return a.wikidata || '';
      if (a.wikidata && (await placeFits(a.wikidata, a)) !== false) return a.wikidata;
      // Wikidata-Suche nur, wenn der (gebündelte, schnelle) Artikel-Abgleich nichts ergab
      const [de, en] = await Promise.all(wp);
      for (const q of new Set([de?.qid, en?.qid].filter(Boolean))) {
        const fits = await placeFits(q, a);
        if (fits) return q;
        if (fits === false) generic = true;
      }
      return (
        (await qidBySearch(a.title || '', a.lat, a.lng, true).catch(() => '')) ||
        (latin && own.length
          ? await qidBySearch(localName, a.lat, a.lng, true).catch(() => '')
          : '') ||
        (await localP)?.qid ||
        ''
      );
    })();
    const wdP = qidP.then((q) => (q ? wikidataImage(q) : '')).catch(() => '');
    // Artikelbild nur, wenn der Artikel zur gefundenen Wikidata-ID gehört
    const wpImgP = Promise.all([qidP, ...wp]).then(
      ([q, de, en]) => [de, en].find((x) => x?.url && q && x.qid === q)?.url || '',
    );
    // OSM (Overpass) ist oft langsam und erlaubt nur wenige Anfragen gleichzeitig: bei Lokalen sofort
    // (dort die genaueste Quelle), sonst erst, wenn Wikidata/Wikipedia kein Bild haben; höchstens 2,5 s.
    const lazy = (fn) => ({ then: (ok, err) => fn().then(ok, err) });
    const osmP = business
      ? soft(osmNameP, 2500, '')
      : lazy(() =>
          soft(
            qidP.then((q) =>
              q && a.lat != null
                ? overpass(
                    `[out:json][timeout:8];nwr(around:800,${a.lat},${a.lng})["wikidata"="${q}"];out tags 1;`,
                  ).then((e) => osmImage(e?.[0]?.tags))
                : '',
            ),
            2500,
            '',
          ),
        );
    const hit = await firstInOrder([
      ['Wikipedia', localP.then((l) => l?.url || '')],
      ['Wikidata', wdP],
      ['Wikipedia', wpImgP],
      ['OpenStreetMap', osmP],
      // Commons-Fotos mit „zeigt: <Wikidata-ID>“ und das Foto des Wikivoyage-Eintrags: genau zugeordnet,
      // aber erst gefragt, wenn die schnellen Quellen nichts haben
      [
        'Wikimedia Commons',
        lazy(() =>
          business
            ? Promise.resolve('')
            : soft(
                qidP.then((q) => commonsDepicts(q, true)),
                4000,
                '',
              ),
        ),
      ],
      [
        'Wikivoyage',
        lazy(() =>
          soft(
            qidP.then((q) => voyageImage(a, q)),
            6000,
            '',
          ),
        ),
      ],
      // Fotos „in der Nähe“ erst, wenn nichts genau Zugeordnetes da ist: Diese Umkreissuche lässt sich
      // nicht bündeln und würde sonst die Plätze der Drossel vor den genauen Abfragen belegen.
      [
        'Wikimedia Commons',
        lazy(() =>
          !business && a.lat != null ? commonsNear(a.lat, a.lng, names, true) : Promise.resolve(''),
        ),
      ],
      // Auch für Lokale und Geschäfte: derselbe Eintrag im OSM-Verzeichnis, dann Beschreibungen auf Commons
      ['OpenStreetMap', lazy(() => patient(osmPlaceImage(a)))],
      ['Wikimedia Commons', lazy(() => patient(commonsText(a)))],
      ['Website', lazy(() => patient(siteImage(a)))],
    ]);
    const qid = await qidP.catch(() => '');
    const found = qid && qid !== a.wikidata ? { qid } : {};
    return { url: '', src: '', ...hit, ...found, ...(generic ? { generic } : {}) };
  }
  async function streetView(a) {
    const url = await mapillary(a.lat, a.lng);
    return url ? { url, src: 'Mapillary' } : { url: '', src: '' };
  }

  // ── Bewertungen (über den Worker) ───────────────────────────────────
  // TripAdvisor Content API: Suche am Ort, dann Details mit Bewertung und Anzahl.
  async function tripadvisor(a) {
    if (a.lat == null) return null;
    const cat =
      a.type === '🍣 Restaurant'
        ? 'restaurants'
        : a.type === '🏯 Sehenswürdigkeit' || a.type === '🏔️ Ausflug'
          ? 'attractions'
          : '';
    const toRating = (j) => {
      const stars = Number(j?.rating);
      return stars > 0
        ? {
            stars: +stars.toFixed(1),
            count: Number(j.num_reviews) || 0,
            source: 'Tripadvisor',
            url: j.web_url || '',
          }
        : null;
    };
    const hit = (
      (
        await viaServer('ta.search', {
          q: a.title.slice(0, 120),
          lat: a.lat,
          lng: a.lng,
          ...(cat ? { category: cat } : {}),
        })
      )?.data || []
    ).find((x) => sameName(x.name, a.title));
    return hit && /^\d+$/.test(String(hit.location_id))
      ? toRating(await viaServer('ta.details', { id: hit.location_id }))
      : null;
  }

  // ── Tagesausflüge ────────────────────────────────────────────────
  // „Ausflug“ meint Ziele in der Umgebung (z. B. von Kumamoto nach Aso oder Kurokawa Onsen),
  // nicht Parks in der Stadt. Kandidaten kommen aus dem Abschnitt „Go next“/„Ausflüge“ der
  // Wikivoyage-Seite der Station und aus einer KI-Liste klassischer Tagesausflüge; jeder
  // Kandidat braucht echte Koordinaten (Wikivoyage/Wikipedia) im passenden Abstand.
  const TRIP_MIN_KM = 12,
    TRIP_MAX_KM = 200;
  const TRIP_HEAD =
    /^(go next|day trips|nearby|around|ausflüge|ausflugsziele|weiterreise|umgebung|tagesausflüge)$/i;
  function sectionLinks(wikitext) {
    const lines = String(wikitext || '').split('\n');
    const out = [];
    let inSec = false,
      level = 0;
    for (const line of lines) {
      const h = /^(=+)\s*(.*?)\s*\1\s*$/.exec(line);
      if (h) {
        if (inSec && h[1].length <= level) inSec = false;
        if (TRIP_HEAD.test(h[2])) {
          inSec = true;
          level = h[1].length;
        }
        continue;
      }
      if (!inSec) continue;
      // nur das erste Ziel einer Aufzählungszeile, nicht jeden Link im Fließtext
      const first = /\[\[([^\]|#:]+)(?:\|[^\]]*)?\]\]/.exec(line);
      if (/^\s*[*#]/.test(line) && first) out.push(first[1].trim());
      templates(line).forEach((p) => {
        if (p.name) out.push(wikiPlain(p.name));
      });
    }
    return [...new Set(out)].slice(0, 25);
  }
  async function voyageCandidates(lang, city) {
    try {
      const d = await wiki(`${lang}.wikivoyage.org`, {
        action: 'parse',
        page: city,
        prop: 'wikitext',
        redirects: 1,
      });
      return sectionLinks(d?.parse?.wikitext || '').map((t) => ({
        name: t,
        lang,
        from: 'Wikivoyage',
      }));
    } catch (e) {
      return [];
    }
  }
  async function aiCandidates(city, country) {
    if (typeof aiTextRace !== 'function') return [];
    const system =
      'Du bist Reiseführer. Antworte NUR mit JSON im Format {"d":[{"name":"...","en":"..."}]}. ' +
      'Nenne 8 beliebte TAGESAUSFLÜGE von der genannten Stadt aus: Orte, Onsen, Nationalparks, Berge, Inseln, Küsten oder ' +
      'historische Städte, die etwa 20 bis 150 km entfernt liegen – NICHTS innerhalb der Stadt. "name" ist der übliche Name, ' +
      '"en" der Titel des englischen Wikipedia-Artikels. Nur real existierende Ziele.';
    try {
      const list = await aiTextRace(system, JSON.stringify({ stadt: city, land: country || '' }));
      return (Array.isArray(list) ? list : [])
        .map((x) => ({
          name: String(x?.name || '').trim(),
          en: String(x?.en || '').trim(),
          from: 'KI',
        }))
        .filter((x) => x.name && x.name.length < 80)
        .slice(0, 10);
    } catch (e) {
      return [];
    }
  }
  // Koordinaten + Einleitung für mehrere Titel einer Wiki auf einmal
  async function pagesInfo(host, titles) {
    if (!titles.length) return [];
    try {
      const d = await wiki(host, {
        action: 'query',
        titles: titles.slice(0, 20).join('|'),
        prop: 'coordinates|extracts|pageimages',
        exintro: 1,
        explaintext: 1,
        exchars: 700,
        exlimit: 20,
        pithumbsize: 960,
        redirects: 1,
      });
      const redir = {};
      (d?.query?.redirects || []).forEach((r) => {
        redir[r.to] = r.from;
      });
      (d?.query?.normalized || []).forEach((r) => {
        redir[r.to] = redir[r.to] || r.from;
      });
      return (d?.query?.pages || [])
        .filter((p) => !p.missing && p.coordinates?.[0])
        .map((p) => ({
          title: p.title,
          asked: redir[p.title] || p.title,
          lat: p.coordinates[0].lat,
          lng: p.coordinates[0].lon,
          text: (p.extract || '').trim(),
          img: p.thumbnail?.source || null,
        }));
    } catch (e) {
      return [];
    }
  }
  async function dayTrips(city, lat, lng, country) {
    const [vEn, vDe, ai] = await Promise.all([
      voyageCandidates('en', city),
      voyageCandidates('de', city),
      aiCandidates(city, country),
    ]);
    const found = [];
    const take = (p, from, voyage) => {
      const km = distanceKm(lat, lng, p.lat, p.lng);
      if (km < TRIP_MIN_KM || km > TRIP_MAX_KM) return;
      // „Nara, Nara“ → „Nara“, „Aso (city)“ → „Aso“
      const title = p.title
        .replace(/\s*\((?:[^)]*prefecture|[^)]*präfektur|town|city|stadt|village)\)$/i, '')
        .replace(/^(.+?),\s*\1$/, '$1');
      if (found.some((f) => sameName(f.title, title))) return;
      found.push({
        title,
        lat: p.lat,
        lng: p.lng,
        desc: p.text,
        photoUrl: p.img,
        source: from,
        km,
        voyage: voyage ? { lang: voyage, title: p.title } : null,
      });
    };
    (
      await pagesInfo(
        'en.wikivoyage.org',
        vEn.map((c) => c.name),
      )
    ).forEach((p) => take(p, 'Wikivoyage', 'en'));
    (
      await pagesInfo(
        'de.wikivoyage.org',
        vDe.map((c) => c.name),
      )
    ).forEach((p) => take(p, 'Wikivoyage', 'de'));
    // KI-Vorschläge nur, wenn Wikipedia den Ort mit Koordinaten kennt
    const aiEn = ai.map((c) => c.en || c.name);
    (await pagesInfo('en.wikipedia.org', aiEn)).forEach((p) => take(p, 'KI + Wikipedia'));
    // nahe vor fern: Ziele um 30–80 km sind die typischen Tagesausflüge
    return found.sort((x, y) => Math.abs(x.km - 50) - Math.abs(y.km - 50));
  }

  // ── KI-Tipps ─────────────────────────────────────────────────────
  // Was Reiseblogs, Reiseführer und Einheimische je Station empfehlen, von der KI aus ihrem Wissen genannt
  // (kein Suchdienst, keine echten Links). Jeder Tipp wird geprüft, damit nichts Erfundenes in der Liste landet:
  //   Sehenswürdigkeit: englischer Wikipedia-Artikel mit Koordinaten in der Nähe;
  //   Restaurant, Shopping: Treffer in OpenStreetMap (Nominatim) im Umkreis der Station.
  // Ergebnis je Station und Art wird pro Sitzung gemerkt (ein KI-Aufruf, nicht bei jedem Nachladen).
  const TIP_PROMPTS = {
    sight:
      'Nenne 10 Orte IN oder direkt bei der genannten Stadt, die Reiseblogs und Reiseführer besonders empfehlen: ' +
      'Klassiker UND weniger bekannte Geheimtipps (Tempel, Schreine, Museen, Parks, Aussichtspunkte, Viertel, Märkte). ' +
      'Keine Restaurants, Hotels oder Geschäfte.',
    food:
      'Nenne 10 Lokale IN der genannten Stadt, die Einheimische und Reiseführer empfehlen: Restaurants, Imbisse, ' +
      'Izakayas, Cafés oder Spezialitätenläden für die Küche der Region. Nur bekannte, real existierende Lokale mit ' +
      'ihrem üblichen Namen (möglichst in lateinischer Schrift).',
    shop:
      'Nenne 10 Orte IN der genannten Stadt zum Einkaufen, die Reiseführer empfehlen: Märkte, Einkaufsstraßen, ' +
      'Kaufhäuser, Souvenirläden, Spezialgeschäfte der Region. Nur real existierende Orte mit üblichem Namen.',
  };
  const tipCache = new Map();
  async function aiTips(city, lat, lng, country, kind = 'sight', maxKm = 15) {
    if (typeof aiTextRace !== 'function' || lat == null || !TIP_PROMPTS[kind]) return [];
    const key = [city, kind, Math.round(lat * 10), Math.round(lng * 10)].join('|');
    if (tipCache.has(key)) return tipCache.get(key);
    const system =
      'Du bist ein erfahrener Reiseblogger. Antworte NUR mit JSON im Format {"d":[{"name":"...","en":"..."}]}. ' +
      TIP_PROMPTS[kind] +
      ' "name" ist der übliche Name, "en" der Titel des englischen Wikipedia-Artikels (bei Lokalen und Läden der ' +
      'Name in lateinischer Schrift). Nur real existierende Orte.';
    let list = [];
    try {
      const r = await aiTextRace(system, JSON.stringify({ stadt: city, land: country || '' }));
      list = (Array.isArray(r) ? r : [])
        .map((x) => ({ name: String(x?.name || '').trim(), en: String(x?.en || '').trim() }))
        .filter((x) => (x.en || x.name) && (x.en || x.name).length < 80)
        .slice(0, 12);
    } catch (e) {
      return [];
    }
    if (!list.length) return [];
    const out = [];
    const keep = (x) => {
      if (sameName(x.title, city) || out.some((o) => sameName(o.title, x.title))) return;
      out.push({ ...x, source: 'KI-Tipp' });
    };
    if (kind === 'sight') {
      (
        await pagesInfo(
          'en.wikipedia.org',
          list.map((x) => x.en || x.name),
        )
      ).forEach((p) => {
        if (distanceKm(lat, lng, p.lat, p.lng) > maxKm) return;
        const title = p.title.replace(/\s*\((?:[^)]*prefecture|town|city|village)\)$/i, '');
        keep({ title, lat: p.lat, lng: p.lng, desc: p.text, photoUrl: p.img });
      });
    } else {
      const dLat = maxKm / 111,
        dLng = maxKm / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
      const box = [lng - dLng, lat + dLat, lng + dLng, lat - dLat]
        .map((v) => v.toFixed(4))
        .join(',');
      // Zuerst Photon (OSM-Geocoder von Komoot, ohne Schlüssel, ohne Sekundentakt, Umgebung bevorzugt),
      // sonst Nominatim (eine Anfrage pro Sekunde über die gemeinsame Warteschlange der App).
      const viaPhoton = async (q) => {
        const d = await (
          await fetch(
            `https://photon.komoot.io/api/?lang=en&limit=3&lat=${lat}&lon=${lng}&q=${encodeURIComponent(q)}`,
            { signal: AbortSignal.timeout(8000) },
          )
        ).json();
        return (d?.features || []).map((f) => ({
          name: f.properties?.name || '',
          lat: f.geometry?.coordinates?.[1],
          lng: f.geometry?.coordinates?.[0],
        }));
      };
      const viaNominatim = async (q) => {
        if (typeof nominatimFetch !== 'function') return [];
        const d = await (
          await nominatimFetch(
            `https://nominatim.openstreetmap.org/search?format=json&limit=1&bounded=1&accept-language=en&viewbox=${box}&q=${encodeURIComponent(q)}`,
          )
        ).json();
        return (Array.isArray(d) ? d : []).map((r) => ({
          name: r.name || String(r.display_name || '').split(',')[0],
          lat: +r.lat,
          lng: +r.lon,
        }));
      };
      for (const x of list.slice(0, 6)) {
        const q = x.en || x.name;
        let hit = null;
        for (const find of [viaPhoton, viaNominatim]) {
          try {
            // Treffer muss zum genannten Namen passen und in der Nähe liegen (Suchtext allein ist zu unscharf)
            hit = (await find(q)).find(
              (r) =>
                Number.isFinite(r.lat) &&
                Number.isFinite(r.lng) &&
                (sameName(r.name, q) || sameName(r.name, x.name)) &&
                distanceKm(lat, lng, r.lat, r.lng) <= maxKm,
            );
          } catch (e) {
            hit = null;
          }
          if (hit) break;
        }
        if (hit) keep({ title: hit.name, lat: hit.lat, lng: hit.lng });
      }
    }
    tipCache.set(key, out);
    return out;
  }

  // ── Was es am Ausflugsziel gibt ────────────────────────────────────
  // Zu einem Tagesausflug (z. B. Aso) die Sehenswürdigkeiten und Aktivitäten vor Ort:
  // zuerst die „See“/„Do“-Einträge der Wikivoyage-Seite des Ziels, ergänzt um Wikipedia-
  // Artikel im Umkreis von 12 km. Restaurants, Unterkünfte usw. bleiben draußen.
  const IDEA_TPL = /^(see|do|listing|vcard|marker|poi)$/;
  const NO_IDEA_TYPE =
    /^(eat|drink|sleep|buy|go|restaurant|cafe|bar|pub|hotel|hostel|guesthouse|ryokan|camping|shop|supermarket|bank|atm|pharmacy|hospital|police|station|airport|bus|taxi|parking|post|tourist_information|tourist information)$/i;
  function voyageIdeas(wikitext, around) {
    return templates(wikitext)
      .filter(
        (p) =>
          IDEA_TPL.test(p._tpl) &&
          !NO_IDEA_TYPE.test(p.type || '') &&
          (p._tpl !== 'listing' || /^(see|do)$/i.test(p.type || '')),
      )
      .map((p) => {
        const lat = parseFloat(p.lat),
          lng = parseFloat(p.long ?? p.lon ?? p.lng);
        return {
          n: wikiPlain(p.name || ''),
          d: clip(wikiPlain(p.content || p.description || p.beschreibung || ''), 260),
          lat: Number.isFinite(lat) ? lat : null,
          lng: Number.isFinite(lng) ? lng : null,
        };
      })
      .filter(
        (x) =>
          x.n &&
          x.n.length < 90 &&
          (x.lat == null || !around || distanceKm(around.lat, around.lng, x.lat, x.lng) <= 30),
      );
  }
  async function tripIdeas(a, max = 8) {
    const ideas = [];
    const add = (x) => {
      // Staudämme, Ereignisse, Schulen, Geschäfte usw. sind keine Ideen für einen Ausflug (Filter aus app.js)
      const skip =
        (typeof DAM_TITLE_RE !== 'undefined' && DAM_TITLE_RE.test(x.n)) ||
        (x.src === 'Wikipedia' &&
          ((typeof NOT_SIGHT_TITLE_RE !== 'undefined' && NOT_SIGHT_TITLE_RE.test(x.n)) ||
            (typeof EVENT_TITLE_RE !== 'undefined' && EVENT_TITLE_RE.test(x.n)))) ||
        (typeof notASight === 'function' && notASight(x.d, { t: '🏯 Sehenswürdigkeit' }));
      if (!skip && !ideas.some((i) => sameName(i.n, x.n)) && !sameName(x.n, a.title)) ideas.push(x);
    };
    const around = a.lat != null ? { lat: a.lat, lng: a.lng } : null;
    const pages = a.voyage
      ? [a.voyage]
      : [
          { lang: 'en', title: a.title },
          { lang: 'de', title: a.title },
        ];
    for (const pg of pages) {
      if (ideas.length >= max) break;
      try {
        const d = await wiki(`${pg.lang}.wikivoyage.org`, {
          action: 'parse',
          page: pg.title,
          prop: 'wikitext',
          redirects: 1,
        });
        voyageIdeas(d?.parse?.wikitext || '', around).forEach((x) =>
          add({ ...x, src: 'Wikivoyage' }),
        );
      } catch (e) {
        /* nächste Quelle */
      }
    }
    if (ideas.length < 4 && around) {
      try {
        const g = await wiki('en.wikipedia.org', {
          action: 'query',
          list: 'geosearch',
          gscoord: `${around.lat}|${around.lng}`,
          gsradius: 10000,
          gslimit: 40,
        });
        const near = (g?.query?.geosearch || []).filter(
          (x) =>
            !/[\u3040-\u9fff]/.test(x.title) &&
            (typeof categorize !== 'function' || !/Restaurant|Shopping/.test(categorize(x.title))),
        );
        const titles = near.slice(0, 20).map((x) => x.title);
        const info = titles.length
          ? await wiki('en.wikipedia.org', {
              action: 'query',
              titles: titles.join('|'),
              prop: 'extracts',
              exintro: 1,
              explaintext: 1,
              exsentences: 2,
              exlimit: 20,
            })
          : null;
        const byTitle = {};
        (info?.query?.pages || []).forEach((p) => {
          byTitle[p.title] = (p.extract || '').trim();
        });
        near.forEach((x) => {
          const d = byTitle[x.title] || '';
          if (typeof notASight === 'function' && notASight(d, { t: '🏯 Sehenswürdigkeit' })) return;
          if (
            /\b(railway station|school|hospital|district|ward|village|town|city)\b/i.test(
              d.slice(0, 120),
            ) &&
            !/\b(temple|shrine|castle|museum|park|falls|lake|mount|volcano|crater|gorge|onsen|hot spring)\b/i.test(
              d,
            )
          )
            return;
          add({ n: x.title, d: clip(d, 260), lat: x.lat, lng: x.lon, src: 'Wikipedia' });
        });
      } catch (e) {
        /* ohne Wikipedia */
      }
    }
    return ideas.slice(0, max);
  }

  // ── Sehenswürdigkeiten der Station aus Wikivoyage („See“/„Do“) ─────────
  // Kuratierte Reiseführer-Liste der Stadt. Einträge ohne Koordinaten bekommen sie aus Wikipedia;
  // ohne Koordinaten fallen sie weg (die App braucht den Ort für Karte, Entfernung und Route).
  async function citySights(city, lat, lng, maxKm = 15) {
    const around = { lat, lng },
      out = [];
    const add = (x) => {
      if (
        x.lat != null &&
        distanceKm(lat, lng, x.lat, x.lng) <= maxKm &&
        !out.some((o) => sameName(o.title, x.title))
      )
        out.push(x);
    };
    for (const lang of ['en', 'de']) {
      let list = [];
      try {
        const d = await wiki(`${lang}.wikivoyage.org`, {
          action: 'parse',
          page: city,
          prop: 'wikitext',
          redirects: 1,
        });
        list = voyageIdeas(d?.parse?.wikitext || '', around);
      } catch (e) {
        continue;
      }
      const noGeo = list
        .filter((x) => x.lat == null)
        .map((x) => x.n)
        .slice(0, 20);
      const geo = noGeo.length ? await pagesInfo(`${lang}.wikipedia.org`, noGeo) : [];
      list.forEach((x) => {
        const g =
          x.lat == null ? geo.find((p) => sameName(p.asked, x.n) || sameName(p.title, x.n)) : null;
        add({
          title: x.n,
          lat: x.lat ?? g?.lat ?? null,
          lng: x.lng ?? g?.lng ?? null,
          desc: x.d || g?.text || '',
          photoUrl: g?.img || null,
          source: 'Wikivoyage',
        });
      });
    }
    return out;
  }

  // ── 5. Google Places (redaktionelle Beschreibung) ────────────────────
  async function google(title, lat, lng) {
    if (googleCalls >= GOOGLE_CAP || lat == null) return '';
    if (typeof window.googleServerText !== 'function') return '';
    googleCalls++;
    const p = await window.googleServerText(title, lat, lng, 'summary');
    const text = p?.editorialSummary?.text || '';
    if (
      !text ||
      (p.location && distanceKm(lat, lng, p.location.latitude, p.location.longitude) > NEAR_KM)
    )
      return '';
    return text;
  }

  // ── Alles zusammen ────────────────────────────────────────────────
  async function gather(a, opts = {}) {
    const key = `${a.id}|${a.title}|${a.wikidata || ''}|${typeof getLanguage === 'function' ? getLanguage() : ''}`;
    if (!opts.fresh && memo.has(key)) return memo.get(key);
    const run = (async () => {
      const before = reached;
      const title = a.title || '';
      let qid = a.wikidata || '';
      if (qid && (await placeFits(qid, a)) === false) qid = '';
      if (!qid && !scriptLangs(title).length) {
        qid = await qidFromWikipedia(title);
        if (qid) {
          const fits = await placeFits(qid, a);
          if (fits === null) throw new Error('Quellen nicht erreichbar');
          if (!fits) qid = ''; // Artikel über einen Begriff oder einen Ort gleichen Namens woanders
        }
      }
      if (!qid) qid = await qidBySearch(title, a.lat, a.lng);
      if (!qid && a.orig && a.orig !== title) qid = await qidBySearch(a.orig, a.lat, a.lng);
      let ent = null;
      if (qid)
        ent = (await entities([qid], 'claims|sitelinks|labels').catch(() => ({})))[qid] || null;
      const links = ent?.sitelinks || {};
      const local = ent ? siteLang(ent) : '';
      const ui = typeof getLanguage === 'function' && getLanguage() === 'ja' ? 'ja' : ''; // für die Anzeige auf Japanisch
      const langs = ['de', 'en', local, ui].filter((l, i, arr) => l && arr.indexOf(l) === i);
      const texts = [];
      let img = null;
      const wp = await Promise.all(
        langs.map((l) => {
          const t = links[`${l}wiki`]?.title;
          return t ? extract(l, t).then((r) => r && { lang: l, ...r }) : null;
        }),
      );
      wp.filter(
        (r) => r && r.text.length > (/[\u3000-\u9fff\uac00-\ud7af]/.test(r.text) ? 12 : 30),
      ).forEach((r) => {
        texts.push({ src: `Wikipedia (${r.lang})`, text: clip(r.text, 1200) });
        img = img || r.img;
      });
      const [vDe, vEn, osmTags, gText, facts] = await Promise.all([
        voyage('de', links.dewikivoyage?.title || title, qid, a.topPlace),
        voyage('en', links.enwikivoyage?.title || title, qid, a.topPlace),
        opts.osm === false ? null : osm(qid, a.lat, a.lng),
        opts.google ? google(title, a.lat, a.lng) : '',
        ent ? factsOf(ent).catch(() => null) : null,
      ]);
      if (vDe) texts.unshift({ src: 'Wikivoyage (de)', text: clip(vDe, 600) });
      if (vEn) texts.unshift({ src: 'Wikivoyage (en)', text: clip(vEn, 600) });
      if (gText) texts.push({ src: 'Google', text: clip(gText, 300) });
      if (osmTags?.desc) texts.push({ src: 'OpenStreetMap', text: clip(osmTags.desc, 300) });
      const factLines = [];
      if (facts) {
        if (facts.facts.length) factLines.push(`Schutzstatus: ${facts.facts.join(', ')}`);
        if (facts.kinds.length) factLines.push(`Art: ${facts.kinds.join(', ')}`);
        if (facts.built) factLines.push(`Entstanden: ${facts.built}`);
        if (facts.height) factLines.push(`Höhe: ${facts.height} m`);
      }
      if (osmTags?.fee)
        factLines.push(
          `Eintritt: ${/^(yes|ja)$/i.test(osmTags.fee) ? 'kostenpflichtig' : /^(no|nein)$/i.test(osmTags.fee) ? 'frei' : osmTags.fee}`,
        );
      if (osmTags?.wheelchair)
        factLines.push(
          `Rollstuhl: ${osmTags.wheelchair === 'yes' ? 'zugänglich' : osmTags.wheelchair === 'limited' ? 'eingeschränkt' : osmTags.wheelchair === 'no' ? 'nicht zugänglich' : osmTags.wheelchair}`,
        );
      if (reached === before) throw new Error('Quellen nicht erreichbar');
      return {
        qid,
        texts,
        nameDe: ent ? germanName(ent) : '',
        facts: factLines,
        badges: facts ? facts.facts.slice(0, 2) : [],
        badgesL: facts ? facts.factsL.slice(0, 2) : [],
        kinds: facts ? facts.kinds : [],
        site: facts?.site || osmTags?.site || '',
        hours: osmTags?.hours || '',
        img:
          (ent && typeof claimVals(ent, 'P18')[0] === 'string'
            ? filePath(claimVals(ent, 'P18')[0])
            : '') ||
          osmTags?.image ||
          img,
        sources: [
          ...new Set(
            texts.map((t) => t.src.replace(/ \(.*\)$/, '')).concat(qid ? ['Wikidata'] : []),
          ),
        ],
      };
    })();
    memo.set(key, run);
    run.catch(() => memo.delete(key));
    return run;
  }
  // Quelltext für die Zusammenfassung: Reiseführer zuerst, dann Lexikon, zuletzt Fakten.
  function sourceText(info, maxLen = 4000) {
    const parts = info.texts.map((t) => `[${t.src}] ${t.text}`);
    if (info.facts.length) parts.push(`[Fakten] ${info.facts.join('; ')}`);
    let out = '';
    for (const p of parts) {
      if ((out + '\n' + p).length > maxLen) break;
      out += (out ? '\n' : '') + p;
    }
    return out;
  }
  // Lohnt sich eine neue Zusammenfassung? Nur wenn deutlich mehr Stoff da ist als bisher.
  const richEnough = (info, oldDesc) =>
    info.texts.length >= 2 || sourceText(info).length > Math.max(200, (oldDesc || '').length * 1.6);

  window.actSources = {
    openverse,
    placeFits,
    commonsDepicts,
    voyageImage,
    wikiLinks,
    wikiByTitle,
    gather,
    sourceText,
    richEnough,
    templates,
    wikiPlain,
    imageFor,
    imageChoices,
    streetView,
    tripadvisor,
    osmImage,
    looksLikePhoto,
    scriptLangs,
    fileFits,
    photoFits,
    osmPlace,
    dayTrips,
    sectionLinks,
    tripIdeas,
    voyageIdeas,
    citySights,
    aiTips,
    germanNames,
    TRIP_MIN_KM,
    TRIP_MAX_KM,
    SRC_VERSION,
  };
})();
