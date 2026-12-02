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
