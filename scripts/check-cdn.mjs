// Prüft, ob die zur Laufzeit von CDNs geladenen Bibliotheken (pdf.js, Tesseract.js, ZXing, Google Identity)
// erreichbar sind. Die URLs werden aus dem App-Code gelesen, damit die Liste nie veraltet.
// Aufruf: node scripts/check-cdn.mjs   (Exit-Code 1, wenn eine URL nicht mit 2xx antwortet)
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const APP = new URL('../Trip-Planer/', import.meta.url).pathname;
const CDN =
  /https:\/\/(?:cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com|accounts\.google\.com\/gsi)[^'"`\s)]*/g;

export function collectUrls(files) {
  const urls = new Set();
  for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(CDN)) urls.add(m[0]);
  // Basis-Pfade (enden auf /) über ihre package.json prüfen
  return [...urls].map((u) => (u.endsWith('/') ? u + 'package.json' : u)).sort();
}

function appFiles() {
  const out = [join(APP, 'index.html')];
  for (const dir of ['', 'features', 'core'])
    for (const f of readdirSync(join(APP, dir))) if (f.endsWith('.js')) out.push(join(APP, dir, f));
  return out;
}

async function check(url) {
  try {
    const r = await fetch(url, { method: 'GET', redirect: 'follow' });
    return { url, ok: r.ok, status: r.status };
  } catch (e) {
    return { url, ok: false, status: e.message };
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const urls = collectUrls(appFiles());
  const res = await Promise.all(urls.map(check));
  for (const r of res) console.log(`${r.ok ? 'OK  ' : 'FEHL'} ${r.status} ${r.url}`);
  if (res.some((r) => !r.ok)) process.exit(1);
}
