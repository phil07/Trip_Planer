// ─── ERSATZBILD ─────────────────────────────────────────────────────────────
// Gibt es von einem Ziel nirgends ein freies Foto, zeigt die App trotzdem ein Bild – immer beschriftet:
//   „Beispielbild“ – für Dinge, die überall ähnlich aussehen (Ramen, Onsen, Piste). Bewusst nicht für Bauwerke
//                    wie Museen, Tempel oder Burgen: Ein fremdes Gebäude wäre schlicht falsch.
//   „Luftbild“     – sonst die Stelle selbst von oben (Esri World Imagery, wie die Satellitenkarte).
// Wird nicht gespeichert: Die Suche nach einem echten Foto läuft alle paar Tage weiter (renderActImage in app.js).
// Fotos: Wikimedia Commons, freie Lizenzen; jede Beschriftung im Ort-Fenster verweist auf die Quelle.
(() => {
  'use strict';
  // [Muster für Küche bzw. Name, Datei auf Commons]
  const FOOD = [
    [/ramen|ラーメン|らーめん|拉麺|中華そば/i, 'Shoyu_Ramen（Tokyo_Ramen）_-_01.jpg'],
    [/sushi|寿司|鮨|すし/i, 'Sushi_platter.jpg'],
    [/yakiniku|焼肉|焼き肉|ホルモン|jingisukan|ジンギスカン|koreanisch|grill/i, 'Yakiniku_002.jpg'],
    [/yakitori|焼鳥|焼き鳥|hähnchen/i, 'Cooking_yakitori.jpg'],
    [/udon|うどん/i, '鶏天のうどん.jpg'],
    [/soba|蕎麦|そば/i, '一般的なざる蕎麦.jpg'],
    [/tempura|天ぷら/i, 'Tempura_01.jpg'],
    [/okonomiyaki|お好み焼/i, 'Okonomiyaki_001.jpg'],
    [/curry|カレー/i, 'Beef_curry_rice_003.jpg'],
    [/donburi|丼/i, 'Gyudon_by_jetalone_in_Higashi-Ginza,_Tokyo.jpg'],
    [/fisch|meeresfr|seafood|海鮮/i, 'Plateau_van_zeevruchten.jpg'],
    [/pizza|italienisch|ピザ/i, 'Pizza-3007395.jpg'],
    [/burger|バーガー/i, 'RedDot_Burger.jpg'],
    [/steak|ステーキ/i, 'Steak_with_shitaki_mushrooms.jpg'],
    [/\beis\b|ice cream|gelato|アイス/i, 'Vanilla_Ice_Cream_Cone_at_Camp_Manitoulin.jpg'],
    [/caf[eé]|kuchen|dessert|cake|bäckerei|bakery|カフェ|喫茶|珈琲/i, 'Pound_layer_cake.jpg'],
    [/izakaya|居酒屋|\bbar\b/i, 'Izakaya_Exterior_Gotanda.jpg'],
  ];
  const SHOP = [
    [/sake|酒/i, 'Overflowing_sake_glass_in_masu.jpg'],
    [/market|markt|市場/i, 'Myeongdong_night_market_seoul_4.jpg'],
    [
      /mall|shopping cent|einkaufszentrum|aeon|イオン|モール|outlet/i,
      '2018_Mall_of_America_01.jpg',
    ],
    [/./, 'Shōtengai_of_Nakano_Interior.jpg'],
  ];
  const BUILDING = /museum|museo|musée|galerie|gallery|temple|tempel|castle|burg\b|schloss|church|kirche|cathedral|tower|turm|美術館|博物館|資料館|寺|城/i; // prettier-ignore
  const SIGHT = [
    [/sake|酒造/i, 'Overflowing_sake_glass_in_masu.jpg'],
    [/aquarium|水族館/i, 'Male_whale_shark_at_Georgia_Aquarium.jpg'],
    [/\bski\b|piste|snow park|スキー/i, 'Mindersjochabfahrt.JPG'],
    [/ropeway|seilbahn|cable car|ロープウェ/i, 'Corona_Cable_Cars,_Table_Mountain.jpg'],
    [/onsen|hot spring|therme|温泉/i, 'Onsen_in_Nachikatsuura,_Japan.jpg'],
    [/planetarium|プラネタリウム/i, 'Belgrade_Planetarium_theatre_day.jpg'],
    [/amusement|freizeitpark|遊園地/i, 'Luna_Park_Melbourne_scenic_railway.jpg'],
  ];
  const first = (list, text) => list.find(([re]) => re.test(text))?.[1] || '';
  function exampleFile(a) {
    const name = [a.title, a.titleDe, a.orig].filter(Boolean).join(' ');
    if (a.type === '🍣 Restaurant') {
      const kind = (Array.isArray(a.cuisine) ? a.cuisine : []).join(' ');
      return first(FOOD, kind) || first(FOOD, name) || 'Barbieri_-_ViaSophia25668.jpg';
    }
    if (a.type === '🛍️ Shopping') return first(SHOP, name);
    return first(BUILDING.test(name) ? SIGHT.slice(0, 1) : SIGHT, name);
  }
  // Ausschnitt um das Ziel: Läden und Gebäude nah, Ausflugsziele (Seen, Berge) mit Umgebung
  function aerialUrl(a, px) {
    const half = a.type === '🏔️ Ausflug' ? 700 : 170; // Meter vom Mittelpunkt zum linken und rechten Rand
    const dLat = ((half * 2) / 3 / 111320).toFixed(6),
      dLng = (half / (111320 * Math.max(0.05, Math.cos((a.lat * Math.PI) / 180)))).toFixed(6);
    const box = [a.lng - +dLng, a.lat - +dLat, a.lng + +dLng, a.lat + +dLat];
    const w = px <= 160 ? 240 : 960;
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?bbox=${box.map((x) => x.toFixed(6)).join(',')}&bboxSR=4326&imageSR=3857&size=${w},${(w * 2) / 3}&format=jpg&f=image`;
  }
  // px: Breite der Anzeige. Liefert { url, note, href } oder null (bewusst ohne Bild, ohne Standort).
  window.substituteImage = (a, px = 400) => {
    if (!a || a.imgPick === 'none') return null;
    const file = exampleFile(a);
    if (file)
      return {
        url: wmThumb(
          `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=960`,
          px,
        ),
        note: _t('subimage.beispiel'),
        source: 'Wikimedia Commons',
        href: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}`,
      };
    if (!Number.isFinite(a.lat) || !Number.isFinite(a.lng)) return null;
    return {
      url: aerialUrl(a, px),
      note: _t('subimage.luftbild'),
      source: 'Esri World Imagery',
      href: 'https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9',
    };
  };
})();
