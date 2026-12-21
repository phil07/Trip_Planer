// CSP und Code müssen zusammenpassen: Jede CDN-Adresse in features/bookingread.js braucht einen Eintrag in
// script-src (bzw. worker-src), und es gibt keinen ganzen CDN-Host mehr. Nach einer Versionsänderung der
// Bibliotheken fällt das hier auf, bevor der Browser die Datei im Betrieb blockiert.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const headers = readFileSync(new URL('../Trip-Planer/_headers', import.meta.url), 'utf8');
const csp = headers.match(/Content-Security-Policy: (.+)/)[1];
const directive = (name) =>
  (csp.split(';').find((d) => d.trim().startsWith(name + ' ')) || '').trim().split(/\s+/).slice(1);
// CSP-Pfadregel: endet der Pfad auf "/", gilt er als Präfix, sonst muss er genau passen.
function allowed(list, url) {
  const u = new URL(url);
  return list.some((src) => {
    if (!/^https?:\/\//.test(src)) return false;
    const s = new URL(src);
    if (s.origin !== u.origin) return false;
    if (s.pathname === '/' && !src.endsWith('/')) return true;
    if (src.endsWith('/')) return u.pathname.startsWith(s.pathname);
    return u.pathname === s.pathname;
  });
}
const code = readFileSync(
  new URL('../Trip-Planer/features/bookingread.js', import.meta.url),
  'utf8',
);
const cdnUrls = [
  ...code.matchAll(/'(https:\/\/(?:cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net)[^']+)'/g),
].map((m) => m[1]);
// Beim Lauf beobachtet: Tesseract holt Worker und WASM-Kern selbst (Version steht in tesseract.js)
const TESSERACT_RUNTIME = [
  'https://cdn.jsdelivr.net/npm/tesseract.js@v5.1.1/dist/worker.min.js',
  'https://cdn.jsdelivr.net/npm/tesseract.js-core@v5.1.1/tesseract-core-simd-lstm.wasm.js',
  'https://cdn.jsdelivr.net/npm/tesseract.js-core@v5.1.1/tesseract-core-lstm.wasm.js',
  'https://cdn.jsdelivr.net/npm/tesseract.js-core@v5.1.1/tesseract-core-simd.wasm.js',
  'https://cdn.jsdelivr.net/npm/tesseract.js-core@v5.1.1/tesseract-core.wasm.js',
];

test('kein ganzer CDN-Host mehr in script-src und worker-src', () => {
  for (const d of ['script-src', 'worker-src']) {
    const list = directive(d);
    assert.ok(list.length > 0, d);
    for (const host of ['https://cdnjs.cloudflare.com', 'https://cdn.jsdelivr.net'])
      assert.ok(!list.includes(host) && !list.includes(host + '/'), `${d}: ${host}`);
  }
});

test('jede CDN-Adresse aus bookingread.js ist in script-src erlaubt', () => {
  assert.ok(cdnUrls.length >= 4, 'Adressen gefunden: ' + cdnUrls.length);
  for (const url of cdnUrls) {
    // Datenordner von pdf.js (Zeichentabellen, Schriften) werden per fetch geholt (connect-src), nicht als Skript
    if (/pdfjs-dist@/.test(url)) continue;
    assert.ok(allowed(directive('script-src'), url), url);
  }
});

test('pdf.js-Worker (Rückfall-Pfad) ist in worker-src erlaubt', () => {
  const w = cdnUrls.find((u) => /pdf\.worker/.test(u));
  assert.ok(w && allowed(directive('worker-src'), w));
});

test('Tesseract-Worker und -Kern aus dem Lauf sind erlaubt, fremde Pakete nicht', () => {
  const list = directive('script-src');
  for (const url of TESSERACT_RUNTIME) assert.ok(allowed(list, url), url);
  assert.ok(!allowed(list, 'https://cdn.jsdelivr.net/npm/jquery@3.7.1/dist/jquery.min.js'));
  assert.ok(!allowed(list, 'https://cdnjs.cloudflare.com/ajax/libs/jquery/3.7.1/jquery.min.js'));
  assert.ok(
    !allowed(list, 'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.0/dist/tesseract.min.js'),
  );
});
