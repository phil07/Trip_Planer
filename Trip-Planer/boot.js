// Vor dem ersten Zeichnen (blockierend im <head>): Farbschema setzen, Start ohne sichtbaren Aufbau, --vh.
// Ausgelagert, damit die Seite ohne Inline-Skript auskommt (strenge Content-Security-Policy).
(function () {
  var t = 'auto';
  try {
    t = localStorage.getItem('tp_theme') || 'auto';
  } catch (e) {
    window.softErr?.(e);
  }
  if (t !== 'light' && t !== 'dark')
    t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
})();
// Start ohne sichtbaren Aufbau: Die Oberfläche bleibt unsichtbar (Hintergrund in Designfarbe),
// bis die App den ersten Stand gezeichnet hat und die Schrift geladen ist – dann kurz einblenden.
// Sicherheitsnetz: spätestens nach 2,5 s wird sie in jedem Fall gezeigt.
(function () {
  var root = document.documentElement,
    shown = false;
  root.classList.add('booting');
  function show() {
    if (shown) return;
    shown = true;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        root.classList.add('booted');
        root.classList.remove('booting');
      });
    });
  }
  window.__appReveal = function () {
    var fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    Promise.race([
      fonts,
      new Promise(function (r) {
        setTimeout(r, 900);
      }),
    ]).then(show, show);
  };
  setTimeout(show, 2500);
})();
(function () {
  function setVh() {
    var h = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
    document.documentElement.style.setProperty('--vh', h * 0.01 + 'px');
  }
  setVh();
  window.addEventListener('resize', setVh);
  window.addEventListener('orientationchange', setVh);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', setVh);
})();
// Sprache festlegen, bevor irgendetwas gezeichnet wird. Neue Nutzer starten auf Englisch. Wer die App schon benutzt
// hat (es gibt gespeicherte Daten, aber noch keine gewählte Sprache), behält Deutsch wie bisher. Ändern lässt sich
// die Sprache in den Einstellungen.
(function () {
  var LANGS = ['de', 'en', 'ja'],
    lang = 'en';
  try {
    var saved = localStorage.getItem('tp_lang');
    if (LANGS.indexOf(saved) >= 0) lang = saved;
    else {
      for (var i = 0; i < localStorage.length; i++)
        if (/^(tp_|jp26)/.test(localStorage.key(i))) lang = 'de';
      localStorage.setItem('tp_lang', lang);
    }
  } catch (e) {
    window.softErr?.(e);
  }
  window.tpLang = lang;
  document.documentElement.lang = lang;
  if (lang === 'de') return;
  // Wörterbuch noch vor core/i18n.js laden, damit schon der erste Bildaufbau übersetzt ist. document.write, weil nur so
  // ein defer-Skript seinen Platz vor den Skripten am Seitenende bekommt; deutsche Nutzer laden es gar nicht erst.
  document.write('<script src="i18n/' + lang + '.js" defer></script>');
  // Name und Kurzbefehle der installierten App in der eigenen Sprache
  document.addEventListener('DOMContentLoaded', function () {
    var m = document.querySelector('link[rel="manifest"]');
    if (m) m.setAttribute('href', 'manifest.' + lang + '.json');
  });
})();
