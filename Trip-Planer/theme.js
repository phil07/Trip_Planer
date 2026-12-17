// Farbschema der App auch auf den rechtlichen Seiten (ausgelagert für die Content-Security-Policy).
(function () {
  var t = 'auto';
  try {
    t = localStorage.getItem('tp_theme') || 'auto';
  } catch (e) {}
  if (t !== 'light' && t !== 'dark')
    t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
})();
