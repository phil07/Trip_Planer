// Versionsprüfung (scripts/check-version.mjs): Regeln als Funktionen und echte Git-Szenarien.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import {
  parseVersion,
  isValidVersion,
  compareVersions,
  versionFromSource,
  checkVersion,
  isAppPath,
  run,
} from '../scripts/check-version.mjs';

const src = (v) => `// Kommentar\nself.APP_VERSION = '${v}';\n`;

test('Format: nur v<Zahl>, numerisch verglichen', () => {
  assert.equal(parseVersion('v424'), 424);
  assert.equal(parseVersion('v1000'), 1000);
  for (const bad of ['424', 'v', 'v0', 'v042', 'v4.2', 'V424', 'v424a', ' v424', '', null])
    assert.equal(isValidVersion(bad), false, String(bad));
  assert.ok(compareVersions('v500', 'v499') > 0);
  assert.ok(compareVersions('v1000', 'v999') > 0); // als Text wäre „v1000“ < „v999“
  assert.equal(versionFromSource(src('v425')), 'v425');
  assert.throws(() => versionFromSource(src('v425') + src('v426')), /genau einmal/);
  assert.throws(() => versionFromSource("self.APP_VERSION = 'v4.2';"), /Ungültige Version/);
});

test('App-Pfade: App, Android-Hülle und Build verlangen eine neue Version, Doku und Tests nicht', () => {
  for (const p of [
    'Trip-Planer/app.js',
    'android/app/src/main/AndroidManifest.xml',
    'capacitor.config.json',
    'scripts/build.mjs',
  ])
    assert.ok(isAppPath(p), p);
  for (const p of [
    'docs/PWA.md',
    'tests/x.test.mjs',
    'README.md',
    '.github/workflows/test.yml',
    'Trip-Planer.md',
  ])
    assert.equal(isAppPath(p), false, p);
});

test('Regeln: Tabelle der Szenarien', () => {
  const app = ['Trip-Planer/app.js'];
  const cases = [
    [
      'App geändert, Version nicht erhöht',
      { headVersion: 'v424', baseVersions: ['v424'], changedFiles: app },
      false,
    ],
    [
      'App geändert, Version erhöht',
      { headVersion: 'v425', baseVersions: ['v424'], changedFiles: app },
      true,
    ],
    [
      'Version zurückgesetzt',
      { headVersion: 'v423', baseVersions: ['v424'], changedFiles: app },
      false,
    ],
    [
      'Version zurückgesetzt ohne App-Änderung',
      { headVersion: 'v423', baseVersions: ['v424'], changedFiles: ['docs/x.md'] },
      false,
    ],
    [
      'Ungültiges Format',
      { headVersion: 'v42a', baseVersions: ['v424'], changedFiles: app },
      false,
    ],
    [
      'Bereits existierender Release-Tag',
      { headVersion: 'v425', baseVersions: ['v424'], changedFiles: app, tags: ['v424', 'v425'] },
      false,
    ],
    [
      'v424 → v425',
      { headVersion: 'v425', baseVersions: ['v424'], changedFiles: app, tags: ['v424'] },
      true,
    ],
    ['v499 → v500', { headVersion: 'v500', baseVersions: ['v499'], changedFiles: app }, true],
    ['v999 → v1000', { headVersion: 'v1000', baseVersions: ['v999'], changedFiles: app }, true],
    [
      'Nur Doku geändert, Version gleich',
      { headVersion: 'v424', baseVersions: ['v424'], changedFiles: ['docs/x.md'] },
      true,
    ],
    [
      'PR: main ist inzwischen weiter (gleiche Nummer)',
      { headVersion: 'v425', baseVersions: ['v424', 'v425'], changedFiles: app },
      false,
    ],
    [
      'Erster Commit ohne Basis',
      { headVersion: 'v1', baseVersions: [null], changedFiles: app },
      true,
    ],
  ];
  for (const [name, input, ok] of cases) assert.equal(checkVersion(input).ok, ok, name);
  assert.match(checkVersion(cases[0][1]).errors[0], /auf v425 erhöhen/);
});

// Echte Repositories: mehrere Commits, Pull Request gegen einen weitergelaufenen main
function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'tp-ver-'));
  const g = (...a) =>
    execFileSync('git', a, {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 't@example.invalid');
  g('config', 'user.name', 'Test');
  g('config', 'commit.gpgsign', 'false');
  const write = (p, c) => {
    mkdirSync(join(dir, dirname(p)), { recursive: true });
    writeFileSync(join(dir, p), c);
  };
  const commit = (files, msg = 'c') => {
    Object.entries(files).forEach(([p, c]) => write(p, c));
    g('add', '-A');
    g('commit', '-q', '-m', msg);
    return g('rev-parse', 'HEAD');
  };
  return { dir, g, commit, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('Git: mehrere Commits seit der Basis zählen zusammen', () => {
  const r = repo();
  try {
    const base = r.commit({ 'Trip-Planer/version.js': src('v424'), 'Trip-Planer/app.js': '1' });
    r.commit({ 'Trip-Planer/app.js': '2' }); // App geändert …
    r.commit({ 'docs/x.md': 'doku' }); // … dann nur Doku: zusammen trotzdem App-Änderung
    let res = run({ base, cwd: r.dir });
    assert.equal(res.ok, false);
    assert.equal(res.appChanged, true);
    r.commit({ 'Trip-Planer/version.js': src('v425') });
    res = run({ base, cwd: r.dir });
    assert.equal(res.ok, true);
    // Neuer Branch ohne „before“ (000…): Vergleich mit dem Vorgänger-Commit
    assert.equal(run({ base: '0000000000000000000000000000000000000000', cwd: r.dir }).ok, true);
  } finally {
    r.done();
  }
});

test('Git: Pull Request gegen weitergelaufenen main und bestehende Release-Tags', () => {
  const r = repo();
  try {
    const start = r.commit({ 'Trip-Planer/version.js': src('v424'), 'Trip-Planer/app.js': '1' });
    r.g('tag', 'v424');
    r.g('checkout', '-q', '-b', 'feature');
    r.commit({ 'Trip-Planer/app.js': '2', 'Trip-Planer/version.js': src('v425') });
    r.g('checkout', '-q', 'main');
    r.commit({ 'Trip-Planer/app.js': '3', 'Trip-Planer/version.js': src('v425') }); // main ist schon bei v425
    r.g('checkout', '-q', 'feature');
    assert.equal(run({ base: start, cwd: r.dir }).ok, true); // nur gegen die Merge-Base: ok
    const pr = run({ base: start, alsoBase: 'main', cwd: r.dir });
    assert.equal(pr.ok, false); // gegen main: Nummer doppelt
    assert.match(pr.errors.join(' '), /noch v425/);
    // Release: Tag der eigenen Version existiert schon
    r.g('tag', 'v425');
    const rel = run({ base: start, checkTag: true, cwd: r.dir });
    assert.equal(rel.ok, false);
    assert.match(rel.errors.join(' '), /Release-Tag v425 existiert bereits/);
  } finally {
    r.done();
  }
});

test('CLI: Exit-Code und GitHub-Ausgaben', () => {
  const r = repo();
  try {
    const base = r.commit({ 'Trip-Planer/version.js': src('v499'), 'Trip-Planer/app.js': '1' });
    r.commit({ 'Trip-Planer/app.js': '2', 'Trip-Planer/version.js': src('v500') });
    const out = join(r.dir, 'gh-out');
    writeFileSync(out, '');
    const script = join(process.cwd(), 'scripts/check-version.mjs');
    execFileSync('node', [script, '--base', base], {
      cwd: r.dir,
      env: { ...process.env, GITHUB_OUTPUT: out },
      stdio: 'pipe',
    });
    assert.match(
      execFileSync('cat', [out], { encoding: 'utf8' }),
      /version=v500\napp_changed=true/,
    );
    r.commit({ 'Trip-Planer/app.js': '3' });
    const head = r.g('rev-parse', 'HEAD~1');
    assert.throws(
      () => execFileSync('node', [script, '--base', head], { cwd: r.dir, stdio: 'pipe' }),
      (e) => e.status === 1,
    );
  } finally {
    r.done();
  }
});
