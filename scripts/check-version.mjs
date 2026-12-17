#!/usr/bin/env node
// Versionsprüfung für CI (siehe docs/RELEASE.md).
//
// Regeln:
// - APP_VERSION in Trip-Planer/version.js hat genau das Format v<Zahl> (v1, v424, v1000; keine führende Null).
// - Versionen werden als Zahl verglichen, nie als Text (v500 > v499, v1000 > v999).
// - Ändert sich etwas an der App (APP_PATHS), muss die Version gegenüber dem Basisstand steigen.
// - Ein Rückschritt ist nie erlaubt.
// - Mit --check-tag: Gibt es den Git-Tag dieser Version schon, schlägt die Prüfung fehl (kein doppeltes Release).
//
// Aufruf:
//   node scripts/check-version.mjs --base <commit|ref> [--also-base <ref>] [--check-tag]
// --base       Stand, gegen den verglichen wird (Push: github.event.before, PR: Basis-Commit).
//              Leer oder 000… (neuer Branch): HEAD~1, ohne Vorgänger nur Formatprüfung.
// --also-base  zusätzlicher Vergleichsstand (z. B. origin/main bei Pull Requests): die Version muss
//              auch über dessen Version liegen, wenn die App geändert wurde.
// Schreibt version und app_changed nach $GITHUB_OUTPUT, wenn gesetzt.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const VERSION_FILE = 'Trip-Planer/version.js';
// Alles, was in PWA oder APK landet, verlangt eine neue Version
export const APP_PATHS = ['Trip-Planer/', 'android/', 'capacitor.config.json', 'scripts/build.mjs'];

const VERSION_RE = /^v([1-9]\d{0,8})$/;
export function parseVersion(v) {
  const m = VERSION_RE.exec(String(v ?? ''));
  if (!m)
    throw new Error(
      `Ungültige Version „${v}“ – erlaubt ist nur v<Zahl> ohne führende Null, z. B. v425.`,
    );
  return Number(m[1]);
}
export function isValidVersion(v) {
  try {
    parseVersion(v);
    return true;
  } catch {
    return false;
  }
}
export const compareVersions = (a, b) => parseVersion(a) - parseVersion(b);

// Liest APP_VERSION aus dem Inhalt von version.js; die Zuweisung muss genau einmal vorkommen.
export function versionFromSource(src) {
  const hits = [...String(src ?? '').matchAll(/^\s*self\.APP_VERSION\s*=\s*'([^']*)'\s*;\s*$/gm)];
  if (hits.length !== 1)
    throw new Error(
      `${VERSION_FILE}: APP_VERSION muss genau einmal als self.APP_VERSION = 'v…'; gesetzt sein (gefunden: ${hits.length}).`,
    );
  parseVersion(hits[0][1]);
  return hits[0][1];
}

export const isAppPath = (p) =>
  APP_PATHS.some((a) => (a.endsWith('/') ? p.startsWith(a) : p === a));

// Kern der Prüfung, ohne Git: liefert { ok, errors, appChanged }.
// baseVersions: Versionen der Vergleichsstände (null = nicht vorhanden, z. B. erster Commit).
export function checkVersion({ headVersion, baseVersions = [], changedFiles = [], tags = null }) {
  const errors = [];
  const appChanged = changedFiles.some(isAppPath);
  let head;
  try {
    head = parseVersion(headVersion);
  } catch (e) {
    return { ok: false, errors: [e.message], appChanged };
  }
  for (const bv of baseVersions) {
    if (bv == null) continue;
    let base;
    try {
      base = parseVersion(bv);
    } catch {
      continue;
    } // alter Stand mit anderem Format: nur der neue zählt
    if (head < base) errors.push(`Versionsrückschritt: ${headVersion} ist kleiner als ${bv}.`);
    else if (appChanged && head === base)
      errors.push(
        `App-Dateien geändert, aber die Version ist noch ${headVersion} – in ${VERSION_FILE} auf v${base + 1} erhöhen.`,
      );
  }
  if (tags && tags.includes(headVersion))
    errors.push(
      `Release-Tag ${headVersion} existiert bereits – Version erhöhen statt ein Release doppelt zu bauen.`,
    );
  return { ok: !errors.length, errors, appChanged };
}

// ─── Git-Anbindung ─────────────────────────────────────────────────────────
const git = (args, cwd) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const tryGit = (args, cwd) => {
  try {
    return git(args, cwd);
  } catch {
    return null;
  }
};
const isNullSha = (s) => !s || /^0+$/.test(s);

export function resolveBase(base, cwd) {
  if (!isNullSha(base) && tryGit(['rev-parse', '--verify', `${base}^{commit}`], cwd))
    return git(['rev-parse', `${base}^{commit}`], cwd);
  return tryGit(['rev-parse', '--verify', 'HEAD~1^{commit}'], cwd); // neuer Branch / unbekannter Stand
}
const versionAt = (ref, cwd) => {
  const src = tryGit(['show', `${ref}:${VERSION_FILE}`], cwd);
  if (src == null) return null;
  try {
    return versionFromSource(src);
  } catch {
    return null;
  }
};

export function run({ base = '', alsoBase = '', checkTag = false, cwd = process.cwd() } = {}) {
  const headVersion = versionFromSource(git(['show', `HEAD:${VERSION_FILE}`], cwd));
  const baseSha = resolveBase(base, cwd);
  const baseVersions = [],
    changed = new Set();
  if (baseSha) {
    // Merge-Base: bei mehreren Commits und Pull Requests zählen alle Änderungen seit dem gemeinsamen Stand
    const mb = tryGit(['merge-base', baseSha, 'HEAD'], cwd) || baseSha;
    git(['diff', '--name-only', mb, 'HEAD'], cwd)
      .split('\n')
      .filter(Boolean)
      .forEach((f) => changed.add(f));
    baseVersions.push(versionAt(mb, cwd));
    if (mb !== baseSha) baseVersions.push(versionAt(baseSha, cwd));
  }
  if (alsoBase && tryGit(['rev-parse', '--verify', `${alsoBase}^{commit}`], cwd))
    baseVersions.push(versionAt(alsoBase, cwd));
  const tags = checkTag ? git(['tag', '--list', 'v*'], cwd).split('\n').filter(Boolean) : null;
  return {
    headVersion,
    baseSha,
    baseVersions,
    changedFiles: [...changed],
    ...checkVersion({ headVersion, baseVersions, changedFiles: [...changed], tags }),
  };
}

function main(argv) {
  const opt = { base: '', alsoBase: '', checkTag: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--base') opt.base = argv[++i] || '';
    else if (argv[i] === '--also-base') opt.alsoBase = argv[++i] || '';
    else if (argv[i] === '--check-tag') opt.checkTag = true;
    else {
      console.error(`Unbekannte Option: ${argv[i]}`);
      return 2;
    }
  }
  let r;
  try {
    r = run(opt);
  } catch (e) {
    console.error(`::error::${e.message}`);
    return 1;
  }
  const shown = r.baseVersions.filter(Boolean).join(', ') || '–';
  console.log(
    `Version ${r.headVersion} · Basis ${r.baseSha ? r.baseSha.slice(0, 7) : '–'} (${shown}) · App geändert: ${r.appChanged ? 'ja' : 'nein'}`,
  );
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `version=${r.headVersion}\napp_changed=${r.appChanged}\n`,
    );
  if (!r.ok) {
    r.errors.forEach((e) => console.error(`::error::${e}`));
    return 1;
  }
  console.log('Versionsprüfung bestanden.');
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href)
  process.exit(main(process.argv.slice(2)));
