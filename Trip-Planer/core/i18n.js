// ─── Sprache / Übersetzungen ─────────────────────────────────────────────────
// Wörterbücher liegen als verschachteltes JSON in i18n/<sprache>.json (Schlüssel z. B. "app.language.label").
// Deutsch ist die Ausgangssprache und der Rückfall: Fehlt ein Schlüssel in der gewählten Sprache, gilt der deutsche
// Text, fehlt er auch dort, der Schlüssel selbst. Welche Sprache beim ersten Start gilt, legt boot.js fest:
// neue Nutzer Englisch, wer die App schon hatte, behält Deutsch.
//
// Statisches HTML (index.html) bleibt auf Deutsch im Markup – so ist der erste Bildaufbau sofort fertig und
// offline ohne Wörterbuch lesbar. Die Texte unter "html.*" in de.json sind genau diese Markup-Texte; beim
// Sprachwechsel ersetzt applyI18n() Textknoten und Attribute (placeholder, aria-label, title, alt), deren
// deutscher Text dort vorkommt, durch die Übersetzung – und stellt sie beim Wechsel zurück auf Deutsch wieder
// her. Elemente mit translate="no" bleiben unverändert.
//
// Dynamisch erzeugte Texte holen ihren Text über t(key, params); Platzhalter: {name}.
const I18N_LANGS = ['de', 'en', 'ja'];
const I18N_DEFAULT = 'de';
const I18N_STORE = 'tp_lang';
const I18N_ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
// Wörterbücher: Deutsch aus i18n/dicts.js, Englisch und Japanisch bei Bedarf aus i18n/en.js bzw. ja.js (siehe boot.js; beide generiert aus
// den JSON-Dateien) – damit stehen die Texte schon beim ersten Bildaufbau synchron bereit. Ohne dicts.js (z. B. in Tests) werden die JSON-Dateien geladen.
const i18nDicts = { ...(typeof self !== 'undefined' && self.I18N_DICTS) };
let i18nLang = I18N_DEFAULT;
try {
  const saved = localStorage.getItem(I18N_STORE);
  if (I18N_LANGS.includes(saved)) i18nLang = saved;
} catch {
  // Speicher gesperrt (z. B. privater Modus): für diese Sitzung die Wahl aus boot.js
  if (typeof self !== 'undefined' && I18N_LANGS.includes(self.tpLang)) i18nLang = self.tpLang;
}

const i18nNorm = (s) => String(s).replace(/\s+/g, ' ').trim();

function i18nLookup(dict, key) {
  let o = dict;
  for (const part of String(key).split('.')) {
    if (o == null || typeof o !== 'object') return undefined;
    o = o[part];
  }
  return typeof o === 'string' ? o : undefined;
}

function t(key, params) {
  const s = i18nLookup(i18nDicts[i18nLang], key) ?? i18nLookup(i18nDicts[I18N_DEFAULT], key) ?? key;
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (m, name) => (name in params ? String(params[name]) : m));
}

// Kurzname für app.js: dort heißen viele lokale Variablen „t“ und würden die Funktion verdecken.
const _t = (key, params) => t(key, params);

function getLanguage() {
  return i18nLang;
}

// Locale für Datum, Zahlen und Beträge
function uiLocale() {
  return { en: 'en-GB', ja: 'ja-JP' }[i18nLang] || 'de-DE';
}
// Text in Anführungszeichen der App-Sprache
function quoted(s) {
  const [a, b] = { en: '“”', ja: '「」' }[i18nLang] || '„“';
  return a + s + b;
}
// Zahl mit fester Zahl von Nachkommastellen: 4,5 (de) bzw. 4.5 (en, ja)
function fmtDec(n, digits = 1) {
  return Number(n).toLocaleString(uiLocale(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function i18nLoad(lang) {
  if (i18nDicts[lang]) return Promise.resolve(i18nDicts[lang]);
  // Beim Umschalten in der App: i18n/<sprache>.js nachladen (im Service Worker vorgehalten, geht offline)
  if (typeof loadScriptOnce === 'function' && lang !== I18N_DEFAULT)
    return loadScriptOnce(`i18n/${lang}.js`)
      .then(() => (i18nDicts[lang] = self.I18N_DICTS?.[lang] || {}))
      .catch(() => ({}));
  if (typeof fetch !== 'function') return Promise.resolve({});
  return fetch(`i18n/${lang}.json`)
    .then((r) => (r.ok ? r.json() : {}))
    .then((d) => (i18nDicts[lang] = d && typeof d === 'object' ? d : {}))
    .catch((e) => {
      if (typeof softErr === 'function') softErr(e, 'i18n laden');
      return {};
    });
}

// Deutscher Markup-Text → Pfad unter "html", aus de.json gebaut.
let i18nIndex = null;
function i18nHtmlIndex() {
  if (i18nIndex) return i18nIndex;
  const idx = new Map();
  const walk = (o, path) => {
    for (const [k, v] of Object.entries(o || {})) {
      if (typeof v === 'string') idx.set(i18nNorm(v), `${path}.${k}`);
      else walk(v, `${path}.${k}`);
    }
  };
  walk(i18nDicts.de?.html, 'html');
  if (idx.size) i18nIndex = idx;
  return idx;
}

// Originaltexte: Textknoten → { orig, set }, Element → { attr: { orig, set } }
const i18nTextOrig = new WeakMap();
const i18nAttrOrig = new WeakMap();

function i18nTranslate(german) {
  const path = i18nHtmlIndex().get(i18nNorm(german));
  if (!path) return null;
  return i18nLookup(i18nDicts[i18nLang], path) ?? null;
}

function applyI18n(root) {
  root = root || (typeof document !== 'undefined' ? document.body : null);
  if (!root || typeof document.createTreeWalker !== 'function') return;
  const toDe = i18nLang === I18N_DEFAULT;
  const skip = (el) => !!el?.closest?.('[translate="no"],script,style');
  const walker = document.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (skip(n.parentElement)) continue;
    const rec = i18nTextOrig.get(n);
    if (toDe) {
      // Nur zurücksetzen, wenn der Text noch unsere Übersetzung ist (die App kann ihn inzwischen neu gesetzt haben).
      if (rec && n.nodeValue === rec.set) n.nodeValue = rec.orig;
      continue;
    }
    const base = rec && n.nodeValue === rec.set ? rec.orig : n.nodeValue;
    if (!/\p{L}/u.test(base)) continue;
    const tr = i18nTranslate(base);
    if (tr == null) continue;
    const m = /^(\s*)[\s\S]*?(\s*)$/.exec(base);
    const out = m[1] + tr + m[2];
    if (out !== n.nodeValue) n.nodeValue = out;
    i18nTextOrig.set(n, { orig: base, set: out });
  }
  const sel = I18N_ATTRS.map((a) => `[${a}]`).join(',');
  const els = [root, ...root.querySelectorAll(sel)];
  for (const el of els) {
    if (!el.getAttribute || skip(el)) continue;
    const recs = i18nAttrOrig.get(el) || {};
    for (const a of I18N_ATTRS) {
      const cur = el.getAttribute(a);
      if (cur == null) continue;
      const rec = recs[a];
      if (toDe) {
        if (rec && cur === rec.set) el.setAttribute(a, rec.orig);
        continue;
      }
      const base = rec && cur === rec.set ? rec.orig : cur;
      const tr = i18nTranslate(base);
      if (tr == null) continue;
      if (tr !== cur) el.setAttribute(a, tr);
      recs[a] = { orig: base, set: tr };
    }
    i18nAttrOrig.set(el, recs);
  }
}

function i18nMarkSwitcher() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('[data-lang]').forEach((b) => {
    const on = b.dataset.lang === i18nLang;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

// Der Service Worker hat keinen Zugriff auf localStorage: Sprache für seine Benachrichtigungen im Cache ablegen
function i18nTellWorker(lang) {
  if (typeof caches === 'undefined' || typeof Response === 'undefined') return;
  caches
    .open('trip-planer-lang')
    .then((c) => c.put('./__lang', new Response(lang)))
    .catch(() => {});
}

// Sprache setzen: speichert die Wahl, setzt <html lang>, übersetzt die Oberfläche (ohne Neuladen) und meldet
// "tp:langchange", damit dynamische Ansichten neu zeichnen können.
function setLanguage(lang) {
  if (!I18N_LANGS.includes(lang)) lang = I18N_DEFAULT;
  i18nLang = lang;
  try {
    localStorage.setItem(I18N_STORE, lang);
  } catch {
    // ohne Speicher gilt die Wahl nur für diese Sitzung
  }
  if (typeof document !== 'undefined' && document.documentElement)
    document.documentElement.lang = lang;
  i18nTellWorker(lang);
  return Promise.all([i18nLoad(I18N_DEFAULT), i18nLoad(lang)]).then(() => {
    applyI18n();
    i18nMarkSwitcher();
    if (
      typeof document !== 'undefined' &&
      document.dispatchEvent &&
      typeof CustomEvent === 'function'
    )
      document.dispatchEvent(new CustomEvent('tp:langchange', { detail: { lang } }));
    return lang;
  });
}

// Start: Wörterbücher laden; bei gespeicherter Fremdsprache nach dem ersten Bildaufbau übersetzen.
const i18nReady =
  typeof document === 'undefined'
    ? Promise.resolve(i18nLang)
    : new Promise((resolve) => {
        const go = () => setLanguage(i18nLang).then(resolve, () => resolve(i18nLang));
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
        else go();
      });

if (typeof window !== 'undefined') {
  window.t = t;
  window._t = _t;
  window.setLanguage = setLanguage;
  window.getLanguage = getLanguage;
}
