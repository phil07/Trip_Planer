import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = { window: {}, AbortSignal, console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('../Trip-Planer/features/actsources.js', import.meta.url), 'utf8'), ctx);
const S = ctx.window.actSources;

test('Wikivoyage: Listings (en „see“, de „vCard“) samt verschachtelter Vorlagen und Links lesen', () => {
    const wt = `== See ==
* {{see | name=Kumamoto Castle | alt=熊本城 | wikidata=Q750364 | content=One of the [[Japan#Castles|three great castles]] of Japan, rebuilt after the {{w|2016 Kumamoto earthquakes|2016 earthquake}}. }}
* {{vCard |type=castle |name=Burg Kumamoto |description=Mächtige Burganlage mit '''Museum''' im Hauptturm.}}
{{Quickbar|foo=bar}}`;
    const list = S.templates(wt);
    assert.equal(list.length, 2);
    assert.equal(list[0].wikidata, 'Q750364');
    assert.equal(S.wikiPlain(list[0].content), 'One of the three great castles of Japan, rebuilt after the 2016 earthquake.');
    assert.equal(S.wikiPlain(list[1].description), 'Mächtige Burganlage mit Museum im Hauptturm.');
});

test('Quelltext: Reiseführer und Lexikon mit Herkunft, Fakten am Ende, Länge begrenzt', () => {
    const info = { texts: [{ src: 'Wikivoyage (en)', text: 'Great castle.' }, { src: 'Wikipedia (de)', text: 'Die Burg Kumamoto ist eine Burg.' }], facts: ['Art: Burg', 'Entstanden: 1607'] };
    assert.equal(S.sourceText(info), '[Wikivoyage (en)] Great castle.\n[Wikipedia (de)] Die Burg Kumamoto ist eine Burg.\n[Fakten] Art: Burg; Entstanden: 1607');
    assert.equal(S.sourceText(info, 40), '[Wikivoyage (en)] Great castle.');
    assert.equal(S.richEnough(info, 'kurz'), true);
    assert.equal(S.richEnough({ texts: [{ src: 'Wikipedia (de)', text: 'Kurz.' }], facts: [] }, 'Kurz.'), false);
});

test('Tagesausflüge: Ziele aus „Go next“/„Ausflüge“ lesen, nur erstes Ziel je Zeile, andere Abschnitte nicht', () => {
    const en = `== See ==
* [[Kumamoto Castle]] is great
== Go next ==
* [[Aso]] – active volcano, see also [[Kyushu]]
* [[Kurokawa Onsen|Kurokawa]] – hot spring village
* {{go | name=Amakusa | content=islands}}
=== By train ===
* [[Kagoshima]]
== Stay safe ==
* [[Police]]`;
    assert.deepEqual([...S.sectionLinks(en)], ['Aso', 'Kurokawa Onsen', 'Amakusa', 'Kagoshima']);
    const de = `== Ausflüge ==\n* [[Takachiho]]: Schlucht\n== Literatur ==\n* [[Buch]]`;
    assert.deepEqual([...S.sectionLinks(de)], ['Takachiho']);
});

test('Ausflugsziel: nur „See“/„Do“-Einträge, keine Lokale/Unterkünfte, mit Koordinaten und Text', () => {
    ctx.distanceKm = (a, b, c, d) => Math.hypot(a - c, b - d) * 111;
    const wt = `== See ==
* {{see | name=Nakadake Crater | lat=32.884 | long=131.104 | content=The active crater of [[Mount Aso]]. }}
* {{see | name=Far Away Thing | lat=34.0 | long=135.0 | content=x }}
== Do ==
* {{do | name=Kusasenri | content=Grassy meadow with horses.}}
* {{listing | type=see | name=Aso Shrine | content=One of the oldest shrines.}}
* {{listing | type=eat | name=Some Diner | content=Food.}}
== Eat ==
* {{eat | name=Akaushi Don | content=Beef bowl.}}
== Sleep ==
* {{vCard | type=hotel | name=Aso Hotel }}`;
    const list = S.voyageIdeas(wt, { lat: 32.88, lng: 131.1 });
    assert.deepEqual([...list.map(x => x.n)], ['Nakadake Crater', 'Kusasenri', 'Aso Shrine']);
    assert.equal(list[0].d, 'The active crater of Mount Aso.');
    assert.equal(list[0].lat, 32.884);
    assert.equal(list[1].lat, null);
});

test('Bild für japanischen Namen: Artikel in der Landessprache an genau dieser Stelle, keine de/en-Namenssuche', async () => {
    const asked = [];
    ctx.distanceKm = (a, b, c, d) => Math.hypot(a - c, b - d) * 111;
    ctx.fetchWikiJson = async url => {
        asked.push(url);
        if (url.includes('wbsearchentities')) return { search: [] };
        if (url.startsWith('https://ja.wikipedia.org') && url.includes('geosearch')) return { query: { pages: [
            { title: '宮崎県庁', thumbnail: { source: 'https://x/kencho.jpg' }, pageprops: { wikibase_item: 'Q1' } },
            { title: '橘橋 (宮崎市)', thumbnail: { source: 'https://x/tachibana.jpg' }, pageprops: { wikibase_item: 'Q11546245' } }] } };
        return {};
    };
    const r = await S.imageFor({ title: '橘橋', lat: 31.905, lng: 131.424 });
    assert.equal(r.url, 'https://x/tachibana.jpg');
    assert.equal(r.qid, 'Q11546245');
    assert.ok(asked.some(u => u.includes('language=ja')), 'Wikidata-Suche auf Japanisch');
    assert.ok(!asked.some(u => /\/\/(de|en)\.wikipedia\.org/.test(u)), 'keine unscharfe de/en-Titelsuche');
    assert.deepEqual([...S.scriptLangs('Kumamoto Castle')], []);
    assert.deepEqual([...S.scriptLangs('본정교')], ['ko']);
});
