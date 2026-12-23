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
// Andere Sprache als Deutsch gewählt: ihr Wörterbuch noch vor core/i18n.js laden, damit schon der erste
// Bildaufbau übersetzt ist. document.write, weil nur so ein defer-Skript seinen Platz vor den Skripten am
// Seitenende bekommt; deutsche Nutzer laden die zweite Sprache gar nicht erst.
(function () {
  try {
    if (localStorage.getItem('tp_lang') === 'en')
      document.write('<script src="i18n/en.js" defer></script>');
  } catch (e) {
    window.softErr?.(e);
  }
})();
