// Android-Hülle: keine Android-Sicherung/Geräteübertragung der App-Daten und ein FileProvider,
// der nur die tatsächlich geteilten Ordner freigibt (Reisedokumente und Tresor bleiben privat).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const A = 'android/app/src/main/';
const read = (p) => readFileSync(A + p, 'utf8');
const manifest = read('AndroidManifest.xml');
const app = /<application\b([^>]*)>/.exec(manifest)?.[1] || '';
const attr = (name) => new RegExp(`android:${name}="([^"]*)"`).exec(app)?.[1];
const xmlRes = (ref) => {
  const m = /^@xml\/(\w+)$/.exec(ref || '');
  return m && `res/xml/${m[1]}.xml`;
};
const DOMAINS = ['root', 'file', 'database', 'sharedpref', 'external'];

test('Manifest: Android-Sicherung aus, Regeln für alle Android-Versionen vorhanden', () => {
  assert.equal(attr('allowBackup'), 'false');
  const full = xmlRes(attr('fullBackupContent')),
    extract = xmlRes(attr('dataExtractionRules'));
  assert.ok(full && existsSync(A + full), 'fullBackupContent verweist auf eine vorhandene Datei');
  assert.ok(
    extract && existsSync(A + extract),
    'dataExtractionRules verweist auf eine vorhandene Datei',
  );
  const fb = read(full);
  assert.doesNotMatch(fb, /<include\b/);
  for (const d of DOMAINS)
    assert.match(
      fb,
      new RegExp(`<exclude domain="${d}" path="\\." />`),
      `Auto Backup schließt ${d} aus`,
    );
  const de = read(extract);
  assert.doesNotMatch(de, /<include\b/);
  for (const section of ['cloud-backup', 'device-transfer']) {
    const body = new RegExp(`<${section}>([\\s\\S]*?)</${section}>`).exec(de)?.[1] || '';
    for (const d of DOMAINS)
      assert.match(
        body,
        new RegExp(`<exclude domain="${d}" path="\\." />`),
        `${section} schließt ${d} aus`,
      );
  }
});

test('FileProvider: nicht exportiert, nur Update-Cache und Kamera-Ordner der App', () => {
  const prov = /<provider\b([\s\S]*?)<\/provider>/.exec(manifest)?.[1] || '';
  assert.match(prov, /androidx\.core\.content\.FileProvider/);
  assert.match(prov, /android:exported="false"/);
  const paths = read('res/xml/file_paths.xml').replace(/<!--[\s\S]*?-->/g, '');
  assert.doesNotMatch(
    paths,
    /<(external-path|root-path|files-path|external-media-path)\b/,
    'kein gemeinsamer Speicher, keine App-Dateien',
  );
  const entries = [...paths.matchAll(/<([\w-]+-path)\s+name="([^"]+)"\s+path="([^"]*)"\s*\/>/g)]
    .map((m) => `${m[1]}:${m[3]}`)
    .sort();
  assert.deepEqual(entries, ['cache-path:update/', 'external-files-path:Pictures/']);
  // Die einzige eigene Verwendung legt die APK genau dort ab
  const inst = readFileSync(A + 'java/de/phil07/tripplaner/ApkInstallerPlugin.java', 'utf8');
  assert.match(inst, /new File\(getContext\(\)\.getCacheDir\(\), "update"\)/);
});

test('Zwischendateien (Kamerafotos, Updates) werden beim Start aufgeräumt', () => {
  const main = readFileSync(A + 'java/de/phil07/tripplaner/MainActivity.java', 'utf8');
  assert.match(main, /removeLeftoverFiles\(\);/);
  assert.match(main, /getExternalFilesDir\(Environment\.DIRECTORY_PICTURES\)/);
  assert.match(main, /new File\(getCacheDir\(\), "update"\)/);
});

test('App-Symbol lange drücken: jedes Ziel gibt es in der App, Texte auf Deutsch, Englisch und Japanisch', () => {
  assert.match(
    manifest,
    /android:name="android\.app\.shortcuts"\s+android:resource="@xml\/shortcuts"/,
  );
  const xml = read('res/xml/shortcuts.xml');
  const js = readFileSync('Trip-Planer/app.js', 'utf8');
  const known = (from) => js.slice(js.indexOf(from), js.indexOf('};', js.indexOf(from)));
  const targets = [...xml.matchAll(/android:name="target" android:value="(\w+)"/g)].map(
    (m) => m[1],
  );
  assert.deepEqual(targets, ['dayplan', 'expense', 'journal', 'phrases']);
  for (const t of targets)
    assert.ok(
      new RegExp(`\\b${t}: \\[`).test(
        known('const URL_VIEWS = {') + known('const LAUNCH_ACTIONS = {'),
      ),
      t,
    );
  const plugin = readFileSync(A + 'java/de/phil07/tripplaner/LaunchActionPlugin.java', 'utf8');
  const action = /ACTION = "([^"]+)"/.exec(plugin)[1];
  assert.equal(xml.split(`android:action="${action}"`).length - 1, targets.length);
  // Standard ist Englisch, dazu Deutsch und Japanisch
  const texts = ['', '-de', '-ja'].map((l) => read(`res/values${l}/strings.xml`));
  for (const [, name] of xml.matchAll(/@string\/(\w+)/g))
    for (const x of texts) assert.ok(x.includes(`name="${name}"`), name);
  for (const [, name] of xml.matchAll(/@drawable\/(\w+)/g))
    assert.ok(existsSync(`${A}res/drawable/${name}.xml`), name);
  for (const plugin of ['ApkInstaller', 'BiometricVault', 'SpeechInput', 'SpeechOutput'])
    for (const [, name] of readFileSync(
      A + `java/de/phil07/tripplaner/${plugin}Plugin.java`,
      'utf8',
    ).matchAll(/R\.string\.(\w+)/g))
      // prettier-ignore
      for (const x of texts) assert.ok(x.includes(`name="${name}"`), `${plugin}: ${name}`);
  // Web-App: gleiche vier Ziele in jeder Sprache
  for (const l of ['', '.en', '.ja']) {
    const web = JSON.parse(readFileSync(`Trip-Planer/manifest${l}.json`, 'utf8')).shortcuts;
    assert.deepEqual(
      web.map((x) => x.url.split('=')[1]),
      targets,
    );
  }
});

test('Zurück fragt zuerst die Web-Oberfläche', () => {
  const main = readFileSync(A + 'java/de/phil07/tripplaner/MainActivity.java', 'utf8');
  assert.match(main, /window\.appBack\(\)/);
  assert.match(main, /registerPlugin\(LaunchActionPlugin\.class\)/);
});
