// Ersatzbilder (core/subimage.js): Beispielbild nur, wo es nicht in die Irre führt, sonst Luftbild der Stelle
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const c = { window: {}, _t: (k) => k, wmThumb: (u, px) => u.replace('width=960', 'width=' + px) };
vm.createContext(c);
vm.runInContext(
  fs.readFileSync(new URL('../Trip-Planer/core/subimage.js', import.meta.url), 'utf8'),
  c,
);
const sub = c.window.substituteImage;
const RE = '🍣 Restaurant',
  SI = '🏯 Sehenswürdigkeit',
  at = { lat: 43.796, lng: 142.409 };

test('Lokale: Gericht nach Küche, dann nach Name, sonst ein Gastraum; immer beschriftet', () => {
  const file = (a) => decodeURIComponent(sub({ type: RE, ...a }).href);
  assert.match(file({ title: 'Baikoken', cuisine: ['Ramen'] }), /Ramen/);
  assert.match(file({ title: '焼肉 大黒' }), /Yakiniku/);
  assert.match(file({ title: 'Irgendwas' }), /Barbieri/);
  const s = sub({ type: RE, title: 'Sushi X' }, 44);
  assert.equal(s.note, 'subimage.beispiel');
  assert.match(s.url, /Special:FilePath\/Sushi_platter\.jpg\?width=44$/);
});
test('Bauwerke bekommen nie ein fremdes Gebäude, sondern das Luftbild ihrer Stelle', () => {
  for (const title of [
    'Kunstmuseum',
    'Hoppoji Temple',
    'Burg Matsumae',
    '旭川市博物館',
    'Aussichtspunkt',
  ]) {
    const s = sub({ type: SI, title, ...at });
    assert.equal(s.note, 'subimage.luftbild', title);
    const [w, so, e, n] = new URL(s.url).searchParams.get('bbox').split(',').map(Number);
    assert.ok(w < at.lng && at.lng < e && so < at.lat && at.lat < n);
    assert.ok(Math.abs((w + e) / 2 - at.lng) < 1e-5 && Math.abs((so + n) / 2 - at.lat) < 1e-5);
  }
  assert.equal(sub({ type: SI, title: 'Asahidake Onsen', ...at }).note, 'subimage.beispiel');
});
test('Ohne Standort kein Luftbild, bei „ohne Bild“ gar nichts', () => {
  assert.equal(sub({ type: SI, title: 'Aussichtspunkt' }), null);
  assert.equal(sub({ type: RE, title: 'Ramen', imgPick: 'none' }), null);
});
