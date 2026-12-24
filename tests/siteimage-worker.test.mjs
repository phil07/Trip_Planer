// Vorschaubild der offiziellen Website (worker/siteimage.js): enge Grenzen beim Abruf fremder Seiten
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleSiteImage, previewImage, safeUrl } from '../worker/siteimage.js';

const call = (osm, headers = { origin: 'https://x.test' }, method = 'GET') => {
  const u = new URL('https://x.test/api/siteimage?osm=' + encodeURIComponent(osm));
  return handleSiteImage(new Request(u, { headers, method }), {}, u);
};
// pages: Adresse → [Status, Header, Inhalt]; website: was im OSM-Eintrag steht
async function run(website, pages, osm = 'N1') {
  const asked = [],
    orig = globalThis.fetch;
  globalThis.fetch = async (u, init = {}) => {
    asked.push(u);
    if (u.includes('nominatim')) return Response.json([{ extratags: { website } }]);
    assert.equal(init.redirect, 'manual');
    assert.equal(init.headers.cookie, undefined);
    const p = pages[u];
    if (!p) throw new TypeError('network');
    return new Response(init.method === 'HEAD' ? null : p[2], { status: p[0], headers: p[1] });
  };
  try {
    const res = await call(osm);
    return { status: res.status, body: await res.json(), asked };
  } finally {
    globalThis.fetch = orig;
  }
}
const HTML = { 'content-type': 'text/html; charset=utf-8' };
const JPG = { 'content-type': 'image/jpeg', 'content-length': '150000' };
const og = (src) => `<html><head><meta property="og:image" content="${src}"></head><body>geheim</body>`; // prettier-ignore

test('Nur OSM-Kennung, nur eigene Herkunft, nur GET', async () => {
  for (const bad of ['', 'https://evil.com', 'N0', 'X1', 'N1,W2', 'N1&x=1', 'N' + '9'.repeat(20)])
    assert.equal((await call(bad)).status, 400, bad);
  assert.equal((await call('N1', { origin: 'https://evil.test' })).status, 403);
  assert.equal((await call('N1', {})).status, 403);
  assert.equal((await call('N1', { origin: 'https://x.test' }, 'POST')).status, 405);
});
test('Adressen: nur https auf öffentliche Namen', () => {
  assert.equal(safeUrl('http://www.otokoyama.com/a').href, 'https://www.otokoyama.com/a');
  assert.ok(safeUrl('https://男山.jp/'));
  for (const bad of [
    'https://127.0.0.1/',
    'https://2130706433/',
    'https://0x7f.1/',
    'https://[::1]/',
    'https://localhost/',
    'https://a.internal/',
    'https://nas.local/',
    'https://a.com:8443/',
    'https://u:p@a.com/',
    'ftp://a.com/',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,x',
    'https://a.com/' + 'x'.repeat(2000),
  ])
    // prettier-ignore
    assert.equal(safeUrl(bad), null, bad.slice(0, 40));
});
test('Meta-Angaben: Reihenfolge der Attribute, Anführungszeichen, &amp;', () => {
  assert.equal(previewImage(`<meta content='/a.jpg?x=1&amp;y=2' property='og:image'>`), '/a.jpg?x=1&y=2'); // prettier-ignore
  assert.equal(previewImage('<meta name="twitter:image" content="/t.jpg"><meta property="og:image" content="/o.jpg">'), '/o.jpg'); // prettier-ignore
  assert.equal(previewImage('<meta property="og:image:width" content="1200"><p>og:image</p>'), '');
});
test('Liefert Adresse, Art und Größe – nie Seiteninhalt', async () => {
  const r = await run('http://www.otokoyama.com/', {
    'https://www.otokoyama.com/': [200, HTML, og('/images/ogp.jpg')],
    'https://www.otokoyama.com/images/ogp.jpg': [200, JPG, 'x'],
  });
  assert.deepEqual(r.body, { image: 'https://www.otokoyama.com/images/ogp.jpg', site: 'otokoyama.com', type: 'image/jpeg', bytes: 150000 }); // prettier-ignore
});
test('Weiterleitungen: jede wird geprüft, höchstens drei', async () => {
  const to = (location) => [302, { location }, null];
  const inner = await run('https://a.jp/', { 'https://a.jp/': to('https://169.254.169.254/x') });
  assert.deepEqual(inner.body, { image: '' });
  assert.equal(inner.asked.length, 2);
  const fb = await run('https://a.jp/', { 'https://a.jp/': to('https://www.facebook.com/a') });
  assert.equal(fb.asked.length, 2);
  const loop = await run('https://a.jp/', { 'https://a.jp/': to('https://a.jp/') });
  assert.deepEqual(loop.body, { image: '' });
  assert.equal(loop.asked.length, 5);
  const img = await run('https://a.jp/', {
    'https://a.jp/': [200, HTML, og('https://b.jp/i.jpg')],
    'https://b.jp/i.jpg': to('https://10.0.0.1/i.jpg'),
  });
  assert.deepEqual(img.body, { image: '' });
});
test('Portale, falsche Inhaltsart, fehlende Website und Ausfälle ergeben kein Bild', async () => {
  const none = async (...a) => assert.deepEqual((await run(...a)).body, { image: '' });
  await none('https://tabelog.com/hokkaido/1/', {});
  await none('https://m.facebook.com/x', {});
  await none('', {});
  await none('https://down.jp/', {});
  await none('https://a.jp/', { 'https://a.jp/': [200, { 'content-type': 'application/pdf' }, og('/i.jpg')] }); // prettier-ignore
  await none('https://a.jp/', {
    'https://a.jp/': [200, HTML, og('/i.jpg')],
    'https://a.jp/i.jpg': [200, HTML, 'x'],
  });
});
test('Riesige Seite: nach 256 KB ist Schluss', async () => {
  const r = await run('https://a.jp/', {
    'https://a.jp/': [200, HTML, '<head>' + ' '.repeat(600 * 1024) + '<meta property="og:image" content="/i.jpg">'], // prettier-ignore
    'https://a.jp/i.jpg': [200, JPG, 'x'],
  });
  assert.deepEqual(r.body, { image: '' });
});
