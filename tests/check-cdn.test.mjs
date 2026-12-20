// Tests für scripts/check-cdn.mjs: CDN-URLs werden aus dem Code gesammelt, Basis-Pfade über package.json geprüft.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectUrls } from '../scripts/check-cdn.mjs';

test('check-cdn: sammelt CDN-URLs einmalig, ergänzt package.json bei Basis-Pfaden, ignoriert andere Hosts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cdn-'));
  const a = join(dir, 'a.js');
  const b = join(dir, 'b.html');
  writeFileSync(
    a,
    "load('https://cdn.jsdelivr.net/npm/x@1.0.0/x.min.js'); const base = `https://cdn.jsdelivr.net/npm/y@2.0.0/`;",
  );
  writeFileSync(
    b,
    '<script src="https://cdn.jsdelivr.net/npm/x@1.0.0/x.min.js"></script><a href="https://example.com/z.js">',
  );
  assert.deepEqual(collectUrls([a, b]), [
    'https://cdn.jsdelivr.net/npm/x@1.0.0/x.min.js',
    'https://cdn.jsdelivr.net/npm/y@2.0.0/package.json',
  ]);
});
